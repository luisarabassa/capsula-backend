// Quando algo dá errado no meio do caminho: e-mail que não sai, duas abas mexendo na
// mesma cápsula, links usados fora de ordem
import { describe, it, expect, beforeEach, beforeAll, vi } from "vitest";
import request from "supertest";
import { prisma } from "../../db/prisma.js";
import * as email from "../../email.js";
import { salvarNaConta, salvarPendenteNaConta } from "../../db/capsulas.js";
import { pedirTrocaDeEmail, buscarPorId } from "../../db/usuarios.js";
import { aplicarAjuste, desfazerUltimo, ConflitoAjuste } from "../../db/ajustes.js";
import { obterApp, limparBanco, chamar, criarConta, gerarCapsula, ultimoEmail, tokenDoLink, esperarSegundoPlano } from "../ajuda.js";

let app;
beforeAll(async () => {
  ({ app } = await obterApp());
});
beforeEach(limparBanco);

const ID_QUALQUER = "3f1c2a4e-1b2c-4d5e-8f90-123456789abc";
const SENHA = "senha-boa-123";

describe("e-mail que não sai", () => {
  it("a resposta é a mesma e o erro fica só no log do servidor", async () => {
    const erroNoLog = vi.mocked(console.error);
    vi.mocked(email.enviarLinkConfirmacao).mockRejectedValueOnce(new Error("SMTP fora"));
    const cadastro = await chamar(request(app), "post", "/api/auth/cadastro", { nome: "Ana", email: "ana@teste.com", senha: SENHA });
    expect(cadastro.status).toBe(202);

    const { agente } = await criarConta(app, { email: "bia@teste.com" });
    vi.mocked(email.enviarLinkTrocaEmail).mockRejectedValueOnce(new Error("SMTP fora"));
    expect((await chamar(agente, "patch", "/api/conta", { email: "nova@teste.com", senhaAtual: SENHA })).status).toBe(200);
    vi.mocked(email.enviarLinkTrocaSenha).mockRejectedValueOnce(new Error("SMTP fora"));
    expect((await chamar(agente, "patch", "/api/conta/senha", { senhaAtual: SENHA, novaSenha: "nova-senha-456" })).status).toBe(200);

    await esperarSegundoPlano(); // o cadastro calcula o bcrypt antes do e-mail
    const logs = erroNoLog.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(logs).toContain("falha ao enviar o e-mail do cadastro");
    expect(logs).toContain("falha ao enviar o link de troca de e-mail");
    expect(logs).toContain("falha ao enviar o link de troca de senha");
  });
});

describe("links usados fora de ordem", () => {
  it("duas contas pedem o mesmo e-mail novo: só a primeira a confirmar fica com ele", async () => {
    const ana = await criarConta(app, { email: "ana@teste.com" });
    await chamar(ana.agente, "patch", "/api/conta", { email: "disputado@teste.com", senhaAtual: SENHA });
    const daAna = tokenDoLink(ultimoEmail("troca-email").link);
    const bia = await criarConta(app, { email: "bia@teste.com" });
    await chamar(bia.agente, "patch", "/api/conta", { email: "disputado@teste.com", senhaAtual: SENHA });
    const daBia = tokenDoLink(ultimoEmail("troca-email").link);

    expect((await chamar(request(app), "post", "/api/auth/confirmar-email", { token: daBia })).status).toBe(200);
    expect((await chamar(request(app), "post", "/api/auth/confirmar-email", { token: daAna })).status).toBe(400);
    expect((await buscarPorId(ana.usuario.id)).emailConfirmadoEm).not.toBeNull();
  });

  it("pedir para trocar para o próprio e-mail não gera link", async () => {
    const { usuario } = await criarConta(app);
    expect(await pedirTrocaDeEmail(await buscarPorId(usuario.id), "ana@teste.com")).toBeNull();
  });

  it("salvar uma cápsula que não existe", async () => {
    const { usuario } = await criarConta(app);
    expect(await salvarNaConta(ID_QUALQUER, usuario.id, null, "x")).toBe("nao-encontrada");
    expect(await salvarPendenteNaConta(ID_QUALQUER, usuario.id)).toBe("nao-encontrada");
  });

  it("dados inválidos na conta: mensagem geral", async () => {
    const { agente } = await criarConta(app);
    const res = await chamar(agente, "patch", "/api/conta", {});
    expect(res.status).toBe(400);
    expect(res.body.campos.geral).toBe("Nada para atualizar.");
  });
});

describe("duas abas mexendo na mesma cápsula", () => {
  async function capsulaComTroca() {
    const r = await gerarCapsula(request(app));
    const proposta = await chamar(request(app), "post", `/api/capsulas/${r.id}/chat`, { mensagem: "troca o vestido" });
    const [{ sai, entra }] = proposta.body.trocas;
    const posicao = (await prisma.capsulaPeca.findFirst({ where: { capsulaId: r.id, pecaId: sai.id } })).posicao;
    return { id: r.id, sai: sai.id, entra: entra.id, posicao, itens: r.itens };
  }

  it("a peça que ia sair já saiu (outra aba): conflito e nada muda", async () => {
    const { id, sai, entra, posicao, itens } = await capsulaComTroca();
    const outra = itens.find((p) => p.id !== sai).id;
    await expect(aplicarAjuste(id, { acao: "trocar", trocas: [{ posicao, saiu: outra, entrou: entra }] })).rejects.toBeInstanceOf(ConflitoAjuste);
    await expect(aplicarAjuste(id, { acao: "adicionar", trocas: [{ posicao, saiu: null, entrou: entra, complemento: true }] })).rejects.toBeInstanceOf(ConflitoAjuste);
    await expect(aplicarAjuste(id, { acao: "remover", trocas: [{ posicao: 15, saiu: entra, entrou: null }] })).rejects.toBeInstanceOf(ConflitoAjuste);
    // peça que já está na cápsula entrando de novo (unique): também conflito
    await expect(aplicarAjuste(id, { acao: "trocar", trocas: [{ posicao, saiu: sai, entrou: outra }] })).rejects.toBeInstanceOf(ConflitoAjuste);
    expect(await prisma.ajusteCapsula.count({ where: { capsulaId: id } })).toBe(0);
  });

  it("desfazer depois de a cápsula mudar por fora: 409 com aviso para atualizar", async () => {
    const { id, sai, entra } = await capsulaComTroca();
    expect((await chamar(request(app), "post", `/api/capsulas/${id}/ajustes`, { acao: "trocar", trocas: [{ sai, entra }] })).status).toBe(200);
    // outra aba mudou a mesma vaga
    const outraPeca = (await prisma.peca.findFirst({ where: { categoria: "vestido", id: { notIn: [sai, entra] }, genero: { not: "masculino" } } })).id;
    await prisma.capsulaPeca.updateMany({ where: { capsulaId: id, pecaId: entra }, data: { pecaId: outraPeca } });

    await expect(desfazerUltimo(id)).rejects.toBeInstanceOf(ConflitoAjuste);
    const res = await chamar(request(app), "post", `/api/capsulas/${id}/ajustes/desfazer`, {});
    expect(res.status).toBe(409);
    expect(res.body.erro).toContain("Atualize a página");
  });
});
