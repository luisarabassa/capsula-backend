// Caminhos raros com o banco: corridas entre dois pedidos, respostas do banco fora do comum e
// erros inesperados. Os "spyOn" simulam o que o banco faria nessas situações (difíceis de
// provocar com pedidos de verdade, porque dependem de milissegundos).
import { describe, it, expect, beforeEach, beforeAll, afterEach, vi } from "vitest";
import request from "supertest";
import { prisma } from "../../db/prisma.js";
import { hashEmail } from "../../db/cripto.js";
import { limparDadosVencidos } from "../../db/limpeza.js";
import { salvarNaConta, compartilharDoUsuario, LIMITE_CAPSULAS_SALVAS } from "../../db/capsulas.js";
import { aplicarAjuste, desfazerUltimo, ConflitoAjuste } from "../../db/ajustes.js";
import { confirmarEmailComToken, redefinirSenhaComToken, confirmarTrocaDeSenha, registrarCadastro } from "../../db/usuarios.js";
import { obterApp, limparBanco, chamar, criarConta, cadastrar, gerarCapsula, pedirRedefinicao, tokenDoLink, ultimoEmail } from "../ajuda.js";

let app;
beforeAll(async () => {
  ({ app } = await obterApp());
});
beforeEach(limparBanco);
afterEach(() => vi.restoreAllMocks());

const DIA = 24 * 60 * 60 * 1000;
const ID_QUALQUER = "3f1c2a4e-1b2c-4d5e-8f90-123456789abc";

async function capsulaSalva() {
  const conta = await criarConta(app);
  const r = await gerarCapsula(conta.agente);
  await chamar(conta.agente, "post", `/api/capsulas/${r.id}/salvar`, {});
  return { ...conta, capsula: r };
}

describe("limpeza diária", () => {
  it("apaga a cápsula anônima antiga e deixa a recente", async () => {
    const velha = await gerarCapsula(request(app));
    const nova = await gerarCapsula(request(app));
    await prisma.capsula.update({ where: { id: velha.id }, data: { criadoEm: new Date(Date.now() - 8 * DIA) } });
    expect(await limparDadosVencidos()).toBe(1);
    expect(await prisma.capsula.findUnique({ where: { id: nova.id } })).not.toBeNull();
  });
});

describe("salvar e compartilhar ao mesmo tempo", () => {
  it("dois 'Salvar' juntos: o que passou do limite volta a ser anônimo", async () => {
    const { usuario } = await criarConta(app);
    const r = await gerarCapsula(request(app));
    const contar = vi.spyOn(prisma.capsula, "count");
    contar.mockResolvedValueOnce(LIMITE_CAPSULAS_SALVAS - 1).mockResolvedValueOnce(LIMITE_CAPSULAS_SALVAS + 1);
    expect(await salvarNaConta(r.id, usuario.id, null, (await prisma.capsula.findUnique({ where: { id: r.id } })).ipHash)).toBe("limite");
    expect((await prisma.capsula.findUnique({ where: { id: r.id } })).usuarioId).toBeNull();
  });

  it("cápsula sem faixa etária salva sem mexer no perfil", async () => {
    const { usuario } = await criarConta(app);
    const r = await gerarCapsula(request(app));
    const { ipHash } = await prisma.capsula.update({ where: { id: r.id }, data: { faixaEtaria: null } });
    expect(await salvarNaConta(r.id, usuario.id, null, ipHash)).toBe("salva");
    expect((await prisma.usuario.findUnique({ where: { id: usuario.id } })).faixaEtaria).toBeNull();
  });

  it("dois 'Compartilhar' juntos: os dois recebem o mesmo link", async () => {
    const { usuario, capsula } = await capsulaSalva();
    vi.spyOn(prisma.capsula, "updateMany").mockImplementationOnce(async () => {
      await prisma.capsula.update({ where: { id: capsula.id }, data: { shareToken: "A".repeat(43) } }); // o outro clique gravou antes
      return { count: 0 };
    });
    expect(await compartilharDoUsuario(capsula.id, usuario.id)).toBe("A".repeat(43));
  });

  it("cápsula excluída enquanto compartilhava: null", async () => {
    const { usuario, capsula } = await capsulaSalva();
    vi.spyOn(prisma.capsula, "updateMany").mockImplementationOnce(async () => {
      await prisma.capsula.delete({ where: { id: capsula.id } });
      return { count: 0 };
    });
    expect(await compartilharDoUsuario(capsula.id, usuario.id)).toBeNull();
  });

  it("link sem os complementos, quando a dona escolhe", async () => {
    const { agente, capsula } = await capsulaSalva();
    const { shareToken } = (await chamar(agente, "post", `/api/capsulas/${capsula.id}/compartilhar`, {})).body;
    await chamar(agente, "patch", `/api/capsulas/${capsula.id}/compartilhamento`, { complementos: false });
    expect((await request(app).get(`/api/compartilhadas/${shareToken}`)).body.complementos).toEqual([]);
  });
});

describe("chat e ajustes", () => {
  it("cápsula que não existe (id válido): 404", async () => {
    expect((await chamar(request(app), "post", `/api/capsulas/${ID_QUALQUER}/chat/continuar`, { pedido: { intencao: "trocar" } })).status).toBe(404);
  });

  it("cápsula antiga, sem gênero gravado, conta como feminina", async () => {
    const r = await gerarCapsula(request(app));
    await prisma.capsula.update({ where: { id: r.id }, data: { genero: null } });
    const res = await chamar(request(app), "post", `/api/capsulas/${r.id}/chat/continuar`, { pedido: { intencao: "trocar", categoria: "vestido" } });
    expect(res.status).toBe(200);
  });

  it("peça que entra sem ter sido mostrada antes é marcada como vista", async () => {
    const r = await gerarCapsula(request(app));
    const linha = await prisma.capsulaPeca.findFirst({ where: { capsulaId: r.id, posicao: 0 } });
    const outra = (await prisma.peca.findFirst({ where: { categoria: (await prisma.peca.findUnique({ where: { id: linha.pecaId } })).categoria, id: { notIn: r.itens.map((p) => p.id) } } })).id;
    await aplicarAjuste(r.id, { acao: "trocar", trocas: [{ posicao: 0, saiu: linha.pecaId, entrou: outra, complemento: false }] });
    expect((await prisma.capsula.findUnique({ where: { id: r.id } })).pecasVistas).toContain(outra);
  });

  it("peça que já está na cápsula (P2002) vira conflito; peça que não existe é erro de verdade", async () => {
    const r = await gerarCapsula(request(app));
    await expect(aplicarAjuste(r.id, { acao: "adicionar", trocas: [{ posicao: 12, saiu: null, entrou: r.itens[1].id, complemento: true }] }))
      .rejects.toBeInstanceOf(ConflitoAjuste);
    await expect(aplicarAjuste(r.id, { acao: "adicionar", trocas: [{ posicao: 12, saiu: null, entrou: "peca-que-nao-existe", complemento: true }] }))
      .rejects.not.toBeInstanceOf(ConflitoAjuste);
  });

  it("desfazer quando a peça que voltaria já está em outro lugar (P2002): conflito", async () => {
    const r = await gerarCapsula(request(app));
    const [a, b] = await prisma.capsulaPeca.findMany({ where: { capsulaId: r.id }, orderBy: { posicao: "asc" }, take: 2 });
    const nova = (await prisma.peca.findFirst({ where: { id: { notIn: r.itens.map((p) => p.id) } } })).id;
    await aplicarAjuste(r.id, { acao: "trocar", trocas: [{ posicao: a.posicao, saiu: a.pecaId, entrou: nova, complemento: false }] });
    await prisma.capsulaPeca.update({ where: { capsulaId_posicao: { capsulaId: r.id, posicao: b.posicao } }, data: { pecaId: a.pecaId } });
    await expect(desfazerUltimo(r.id)).rejects.toBeInstanceOf(ConflitoAjuste);
  });

  it("aplicar ou desfazer com erro do banco: conflito vira 409, outro erro vira 500", async () => {
    const r = await gerarCapsula(request(app));
    const cinto = await prisma.peca.findFirst({ where: { categoria: "bolsa", genero: { in: ["feminino", "unissex"] }, id: { notIn: r.itens.map((p) => p.id) } } });
    const ajuste = { acao: "adicionar", trocas: [{ sai: null, entra: cinto.id }] };

    vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(new ConflitoAjuste());
    expect((await chamar(request(app), "post", `/api/capsulas/${r.id}/ajustes`, ajuste)).status).toBe(409);
    vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(new Error("banco caiu"));
    expect((await chamar(request(app), "post", `/api/capsulas/${r.id}/ajustes`, ajuste)).status).toBe(500);
    vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(new Error("banco caiu"));
    expect((await chamar(request(app), "post", `/api/capsulas/${r.id}/ajustes/desfazer`, {})).status).toBe(500);
  });
});

describe("contas: corridas e casos raros", () => {
  it("cadastro com telefone guarda o telefone cifrado", async () => {
    const { token } = await cadastrar({ nome: "Ana Teste", email: "ana@teste.com", senha: "senha-boa-123", telefone: "(51) 99999-0000" });
    const confirmado = await chamar(request(app), "post", "/api/auth/confirmar-email", { token, senha: "senha-boa-123" });
    expect(confirmado.body.usuario.telefone).toBe("51999990000");
  });

  it("dois cadastros do mesmo e-mail no mesmo instante: o segundo vira 'pendente'", async () => {
    const criar = prisma.usuario.create.bind(prisma.usuario);
    vi.spyOn(prisma.usuario, "create").mockImplementationOnce(async (args) => {
      await criar(args); // o outro pedido criou primeiro
      return criar(args); // este bate no e-mail único (P2002)
    });
    const r = await registrarCadastro({ nome: "Ana Teste", email: "ana@teste.com", senha: "senha-boa-123" }, "rede");
    expect(r.tipo).toBe("pendente");
  });

  it("link de confirmação usado por dois pedidos ao mesmo tempo: só um passa", async () => {
    const { token } = await cadastrar({ nome: "Ana Teste", email: "ana@teste.com", senha: "senha-boa-123" });
    vi.spyOn(prisma.tokenConfirmacao, "deleteMany").mockResolvedValueOnce({ count: 0 });
    expect(await confirmarEmailComToken(token, "senha-boa-123")).toBeNull();
  });

  it("erro inesperado ao confirmar o e-mail não é engolido", async () => {
    const { token } = await cadastrar({ nome: "Ana Teste", email: "ana@teste.com", senha: "senha-boa-123" });
    vi.spyOn(prisma.usuario, "update").mockRejectedValueOnce(new Error("banco caiu"));
    await expect(confirmarEmailComToken(token, "senha-boa-123")).rejects.toThrow("banco caiu");
  });

  it("links de senha usados por dois pedidos ao mesmo tempo: só um passa", async () => {
    await criarConta(app);
    const token = tokenDoLink((await pedirRedefinicao("ana@teste.com")).email.link);
    vi.spyOn(prisma.tokenRedefinicao, "updateMany").mockResolvedValueOnce({ count: 0 });
    expect(await redefinirSenhaComToken(token, "nova-senha-456")).toBe(false);

    const { agente } = await criarConta(app, { email: "bia@teste.com" });
    await chamar(agente, "patch", "/api/conta/senha", { senhaAtual: "senha-boa-123", novaSenha: "nova-senha-456" });
    const troca = tokenDoLink(ultimoEmail("troca-senha").link);
    vi.spyOn(prisma.tokenRedefinicao, "updateMany").mockResolvedValueOnce({ count: 0 });
    expect(await confirmarTrocaDeSenha(troca)).toBe(false);
  });

  it("erro inesperado ao criar a conta não vira um cadastro repetido", async () => {
    vi.spyOn(prisma.usuario, "create").mockRejectedValueOnce(new Error("banco caiu"));
    await expect(registrarCadastro({ nome: "Ana Teste", email: "ana@teste.com", senha: "senha-boa-123" }, "rede")).rejects.toThrow("banco caiu");
  });

  it("mudar só o nome mantém o telefone", async () => {
    const { agente } = await criarConta(app);
    await chamar(agente, "patch", "/api/conta", { telefone: "51999990000" });
    expect((await chamar(agente, "patch", "/api/conta", { nome: "Ana Nova" })).body.usuario.telefone).toBe("51999990000");
  });

  it("telefone vazio na conta apaga o telefone", async () => {
    const { agente } = await criarConta(app);
    await chamar(agente, "patch", "/api/conta", { telefone: "51999990000" });
    expect((await chamar(agente, "patch", "/api/conta", { telefone: "" })).body.usuario.telefone).toBeNull();
  });

  it("cápsula do cadastro que não pode mais ser salva: a conta entra mesmo assim, sem a cápsula", async () => {
    const r = await gerarCapsula(request(app));
    const { token } = await cadastrar({ nome: "Ana Teste", email: "ana@teste.com", senha: "senha-boa-123", capsulaPendente: r.id });
    await prisma.capsula.update({ where: { id: r.id }, data: { criadoEm: new Date(Date.now() - 2 * DIA) } });
    const res = await chamar(request(app), "post", "/api/auth/confirmar-email", { token, senha: "senha-boa-123" });
    expect(res.status).toBe(200);
    expect(res.body.capsulaSalva).toBeNull();
  });

  it("troca de e-mail: depois de 3 pedidos na hora para o mesmo endereço, o link não sai", async () => {
    const { agente } = await criarConta(app);
    await prisma.limiteTentativa.create({ data: { chave: `email-troca-email:${hashEmail("nova@teste.com")}`, inicio: new Date(), contagem: 3 } });
    const res = await chamar(agente, "patch", "/api/conta", { email: "nova@teste.com", senhaAtual: "senha-boa-123" });
    expect(res.status).toBe(200);
    expect(res.body.emailPendente).toBe("nova@teste.com"); // a resposta não muda
    expect(ultimoEmail("troca-email")).toBeUndefined();
  });
});
