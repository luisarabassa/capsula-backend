// /api/conta: editar perfil, trocar e-mail (pede a senha e confirma pelo e-mail novo),
// trocar a senha (confirma pelo e-mail) e excluir a conta
import { describe, it, expect, beforeEach, beforeAll } from "vitest";
import request from "supertest";
import { prisma } from "../../db/prisma.js";
import { obterApp, limparBanco, enviados, ultimoEmail, tokenDoLink, chamar, criarConta, gerarCapsula, pedirRedefinicao } from "../ajuda.js";

let app;
beforeAll(async () => {
  ({ app } = await obterApp());
});
beforeEach(limparBanco);

const SENHA = "senha-boa-123";

describe("sem login", () => {
  it.each([["patch", "/api/conta"], ["patch", "/api/conta/senha"], ["delete", "/api/conta"]])("%s %s → 401", async (metodo, rota) => {
    const res = await chamar(request(app), metodo, rota, {});
    expect(res.status).toBe(401);
  });
});

describe("editar perfil", () => {
  it("muda nome, telefone e faixa etária sem pedir senha", async () => {
    const { agente } = await criarConta(app);
    const res = await chamar(agente, "patch", "/api/conta", { nome: "Ana Maria", telefone: "(51) 99999-0000", faixaEtaria: "35a44" });
    expect(res.status).toBe(200);
    expect(res.body.usuario).toMatchObject({ nome: "Ana Maria", telefone: "51999990000", faixaEtaria: "35a44" });
    expect(res.body.emailPendente).toBeUndefined();
    const semTelefone = await chamar(agente, "patch", "/api/conta", { telefone: "" });
    expect(semTelefone.body.usuario.telefone).toBeNull();
  });

  it("mandar o mesmo e-mail não é troca", async () => {
    const { agente, email } = await criarConta(app);
    const res = await chamar(agente, "patch", "/api/conta", { email });
    expect(res.status).toBe(200);
    expect(res.body.emailPendente).toBeUndefined();
  });
});

describe("trocar o e-mail", () => {
  it("sem a senha ou com a senha errada: nada muda (nem o nome)", async () => {
    const { agente } = await criarConta(app);
    const semSenha = await chamar(agente, "patch", "/api/conta", { nome: "Outro", email: "novo@teste.com" });
    expect(semSenha.status).toBe(400);
    expect(semSenha.body.campos.senhaAtual).toBeDefined();
    const errada = await chamar(agente, "patch", "/api/conta", { nome: "Outro", email: "novo@teste.com", senhaAtual: "errada-1" });
    expect(errada.status).toBe(400);
    expect(errada.body.campos.senhaAtual).toBe("Senha incorreta.");
    const eu = await chamar(agente, "get", "/api/auth/eu");
    expect(eu.body.usuario).toMatchObject({ nome: "Ana Teste", email: "ana@teste.com" });
    expect(enviados.filter((e) => e.tipo === "troca-email")).toHaveLength(0);
  });

  it("com a senha: o e-mail só muda no clique do link, e o e-mail antigo recebe um aviso", async () => {
    const { agente } = await criarConta(app);
    const res = await chamar(agente, "patch", "/api/conta", { email: "nova@teste.com", senhaAtual: SENHA });
    expect(res.status).toBe(200);
    expect(res.body.emailPendente).toBe("nova@teste.com");
    expect(res.body.usuario.email).toBe("ana@teste.com");

    const link = ultimoEmail("troca-email");
    expect(link.para).toBe("nova@teste.com");
    const confirmado = await chamar(request.agent(app), "post", "/api/auth/confirmar-email", { token: tokenDoLink(link.link) });
    expect(confirmado.body.usuario.email).toBe("nova@teste.com");
    expect(ultimoEmail("email-trocado")).toMatchObject({ para: "ana@teste.com" });

    expect((await chamar(request(app), "post", "/api/auth/login", { email: "nova@teste.com", senha: SENHA })).status).toBe(200);
    expect((await chamar(request(app), "post", "/api/auth/login", { email: "ana@teste.com", senha: SENHA })).status).toBe(401);
  });

  it("e-mail que já é de outra conta: resposta igual, nada é enviado (não revela quem tem conta)", async () => {
    await criarConta(app, { email: "bia@teste.com" });
    const { agente } = await criarConta(app);
    enviados.length = 0;
    const deOutra = await chamar(agente, "patch", "/api/conta", { email: "bia@teste.com", senhaAtual: SENHA });
    const livre = await chamar(agente, "patch", "/api/conta", { email: "livre@teste.com", senhaAtual: SENHA });
    expect(deOutra.status).toBe(livre.status);
    expect(Object.keys(deOutra.body).sort()).toEqual(Object.keys(livre.body).sort());
    expect(enviados.map((e) => e.para)).toEqual(["livre@teste.com"]);
  });
});

describe("trocar a senha", () => {
  it("só vale depois do link no e-mail; aí todas as sessões caem", async () => {
    const { agente } = await criarConta(app);
    const res = await chamar(agente, "patch", "/api/conta/senha", { senhaAtual: SENHA, novaSenha: "nova-senha-456" });
    expect(res.status).toBe(200);
    expect(res.body.mensagem).toContain("ana@teste.com");

    // antes do clique: a senha antiga continua e a sessão também
    expect((await chamar(request(app), "post", "/api/auth/login", { email: "ana@teste.com", senha: SENHA })).status).toBe(200);
    expect((await chamar(agente, "get", "/api/auth/eu")).body.usuario).not.toBeNull();

    const email = ultimoEmail("troca-senha");
    expect(email.para).toBe("ana@teste.com");
    expect(email.link).toContain("/confirmar-senha?token=");
    const token = tokenDoLink(email.link);
    expect((await chamar(request(app), "post", "/api/auth/confirmar-troca-senha", { token })).status).toBe(200);
    expect((await chamar(request(app), "post", "/api/auth/confirmar-troca-senha", { token })).status).toBe(400);

    expect((await chamar(agente, "get", "/api/auth/eu")).body.usuario).toBeNull();
    expect((await chamar(request(app), "post", "/api/auth/login", { email: "ana@teste.com", senha: SENHA })).status).toBe(401);
    expect((await chamar(request(app), "post", "/api/auth/login", { email: "ana@teste.com", senha: "nova-senha-456" })).status).toBe(200);
  });

  it("senha atual errada: nenhum link sai", async () => {
    const { agente } = await criarConta(app);
    const res = await chamar(agente, "patch", "/api/conta/senha", { senhaAtual: "errada-1", novaSenha: "nova-senha-456" });
    expect(res.status).toBe(400);
    expect(ultimoEmail("troca-senha")).toBeUndefined();
  });

  it("o link da troca não serve no 'esqueci a senha' (e vice-versa)", async () => {
    const { agente, email } = await criarConta(app);
    await chamar(agente, "patch", "/api/conta/senha", { senhaAtual: SENHA, novaSenha: "nova-senha-456" });
    const daTroca = tokenDoLink(ultimoEmail("troca-senha").link);
    expect((await chamar(request(app), "post", "/api/auth/redefinir-senha", { token: daTroca, novaSenha: "escolhida-789" })).status).toBe(400);

    const doEsqueci = tokenDoLink((await pedirRedefinicao(email)).email.link);
    expect((await chamar(request(app), "post", "/api/auth/confirmar-troca-senha", { token: doEsqueci })).status).toBe(400);
  });

  it("link de troca vencido não vale", async () => {
    const { agente } = await criarConta(app);
    await chamar(agente, "patch", "/api/conta/senha", { senhaAtual: SENHA, novaSenha: "nova-senha-456" });
    const token = tokenDoLink(ultimoEmail("troca-senha").link);
    await prisma.tokenRedefinicao.updateMany({ data: { expiraEm: new Date(Date.now() - 1000) } });
    expect((await chamar(request(app), "post", "/api/auth/confirmar-troca-senha", { token })).status).toBe(400);
  });
});

describe("excluir a conta", () => {
  it("pede a senha e apaga a conta e as cápsulas salvas", async () => {
    const { agente, usuario } = await criarConta(app);
    const capsula = await gerarCapsula(agente);
    await chamar(agente, "post", `/api/capsulas/${capsula.id}/salvar`, {});

    expect((await chamar(agente, "delete", "/api/conta", { senha: "errada-1" })).status).toBe(400);
    expect((await chamar(agente, "delete", "/api/conta", { senha: SENHA })).status).toBe(200);
    expect(await prisma.usuario.findUnique({ where: { id: usuario.id } })).toBeNull();
    expect(await prisma.capsula.findUnique({ where: { id: capsula.id } })).toBeNull();
    expect((await chamar(agente, "get", "/api/auth/eu")).body.usuario).toBeNull();
  });
});
