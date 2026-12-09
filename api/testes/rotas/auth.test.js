// /api/auth: cadastro com confirmação por e-mail, login, sessão e senha esquecida.
// Foco em segurança: nenhuma resposta revela quem tem conta.
import { describe, it, expect, beforeEach, beforeAll } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { limparSessoesEncerradas } from "../../middlewares/sessao.js";
import { prisma } from "../../db/prisma.js";
import { hashEmail } from "../../db/cripto.js";
import {
  obterApp, limparBanco, enviados, ultimoEmail, tokenDoLink, chamar, criarConta, cadastrar, gerarCapsula, pedirRedefinicao, esperarSegundoPlano, REDE_A, REDE_B
} from "../ajuda.js";

let app;
beforeAll(async () => {
  ({ app } = await obterApp());
});
beforeEach(limparBanco);

const DADOS = { nome: "Ana Teste", email: "ana@teste.com", senha: "senha-boa-123" };

describe("cadastro", () => {
  it("responde sempre a mesma coisa e a conta só entra com o link + a senha do cadastro", async () => {
    const { res: novo, email, token } = await cadastrar(DADOS);
    expect(novo.status).toBe(202);
    expect(novo.headers["set-cookie"]).toBeUndefined(); // não entra direto

    const login = await chamar(request(app), "post", "/api/auth/login", { email: DADOS.email, senha: DADOS.senha });
    expect(login.status).toBe(401);

    expect(email.para).toBe("ana@teste.com");
    expect(email.link).toMatch(/^http:\/\/localhost:5173\/confirmar-email\?token=/);

    // só o link: pede a senha (o link continua valendo)
    const agente = request.agent(app);
    const semSenha = await chamar(agente, "post", "/api/auth/confirmar-email", { token });
    expect(semSenha.status).toBe(200);
    expect(semSenha.body).toEqual({ precisaSenha: true });
    expect(semSenha.headers["set-cookie"]).toBeUndefined();

    const errada = await chamar(agente, "post", "/api/auth/confirmar-email", { token, senha: "nao-e-essa" });
    expect(errada.status).toBe(400);
    expect(errada.body.campos.senha).toMatch(/Senha incorreta/);

    const confirmado = await chamar(agente, "post", "/api/auth/confirmar-email", { token, senha: DADOS.senha });
    expect(confirmado.status).toBe(200);
    expect(confirmado.body.usuario).toMatchObject({ nome: "Ana Teste", email: "ana@teste.com" });
    expect(confirmado.body.capsulaSalva).toBeNull();
    expect((await chamar(agente, "get", "/api/auth/eu")).body.usuario.email).toBe("ana@teste.com");
  });

  it("a resposta sai antes do cadastro (mesmo tempo com ou sem conta) e não depende do banco", async () => {
    await criarConta(app, DADOS);
    const comConta = await chamar(request(app), "post", "/api/auth/cadastro", { ...DADOS, nome: "Outra" });
    const semConta = await chamar(request(app), "post", "/api/auth/cadastro", { ...DADOS, email: "nova@teste.com" });
    expect(comConta.status).toBe(202);
    expect(comConta.body).toEqual(semConta.body);
  });

  it("e-mail que já tem conta: mesma resposta, nada muda na conta e a dona recebe um aviso", async () => {
    await criarConta(app, DADOS);
    const antes = await prisma.usuario.findUnique({ where: { emailHash: hashEmail(DADOS.email) } });

    const { res: novo } = await cadastrar({ nome: "Hacker", email: "outra@teste.com", senha: "qualquer-123" });
    const { res: repetido, email } = await cadastrar({ nome: "Hacker", email: " ANA@teste.com", senha: "qualquer-123" });
    expect(repetido.status).toBe(novo.status);
    expect(repetido.body).toEqual(novo.body);

    const depois = await prisma.usuario.findUnique({ where: { emailHash: hashEmail(DADOS.email) } });
    expect(depois.nome).toBe(antes.nome);
    expect(depois.senhaHash).toBe(antes.senhaHash);
    expect(email).toMatchObject({ tipo: "conta-existente", para: "ana@teste.com", nome: "Ana Teste" });

    // a senha do "hacker" não entra na conta
    const login = await chamar(request(app), "post", "/api/auth/login", { email: DADOS.email, senha: "qualquer-123" });
    expect(login.status).toBe(401);
  });

  it("cadastro nunca confirmado é refeito com os dados novos e o link antigo para de valer", async () => {
    const { token: primeiro } = await cadastrar(DADOS);
    const { token: segundo } = await cadastrar({ ...DADOS, nome: "Ana Nova", senha: "outra-senha-9" });

    expect((await chamar(request(app), "post", "/api/auth/confirmar-email", { token: primeiro, senha: DADOS.senha })).status).toBe(400);
    const ok = await chamar(request(app), "post", "/api/auth/confirmar-email", { token: segundo, senha: "outra-senha-9" });
    expect(ok.body.usuario.nome).toBe("Ana Nova");
    expect((await chamar(request(app), "post", "/api/auth/login", { email: DADOS.email, senha: "outra-senha-9" })).status).toBe(200);
  });

  it("ataque: cadastrar de novo o e-mail de outra pessoa antes do clique não dá a conta para quem atacou", async () => {
    await cadastrar({ nome: "Vitima", email: "vit@teste.com", senha: "senha-da-vitima" }, REDE_A);
    const { token } = await cadastrar({ nome: "Vitima", email: "vit@teste.com", senha: "senha-do-atacante" }, REDE_B);
    // a vítima abre o link que chegou e digita a senha dela: não confirma
    const res = await chamar(request(app), "post", "/api/auth/confirmar-email", { token, senha: "senha-da-vitima" }, REDE_A);
    expect(res.status).toBe(400);
    expect(res.headers["set-cookie"]).toBeUndefined();
    const atacante = await chamar(request(app), "post", "/api/auth/login", { email: "vit@teste.com", senha: "senha-do-atacante" }, REDE_B);
    expect(atacante.status).toBe(401);
  });

  it("o link de confirmação vale uma vez só e vence em 2 h", async () => {
    const { token } = await cadastrar(DADOS);
    expect((await chamar(request(app), "post", "/api/auth/confirmar-email", { token, senha: DADOS.senha })).status).toBe(200);
    expect((await chamar(request(app), "post", "/api/auth/confirmar-email", { token, senha: DADOS.senha })).status).toBe(400);

    const { token: vencido } = await cadastrar({ ...DADOS, email: "bia@teste.com" });
    const registro = await prisma.tokenConfirmacao.findFirst({ orderBy: { criadoEm: "desc" } });
    expect(registro.expiraEm.getTime() - registro.criadoEm.getTime()).toBeLessThanOrEqual(2 * 60 * 60 * 1000 + 1000);
    await prisma.tokenConfirmacao.update({ where: { id: registro.id }, data: { expiraEm: new Date(Date.now() - 1000) } });
    expect((await chamar(request(app), "post", "/api/auth/confirmar-email", { token: vencido, senha: DADOS.senha })).status).toBe(400);
    expect((await chamar(request(app), "post", "/api/auth/confirmar-email", { token: "x".repeat(43) })).status).toBe(400);
  });

  it("links chutados: depois de 20 falhas em 15 min, 429", async () => {
    const rs = [];
    for (let i = 0; i < 21; i++) rs.push((await chamar(request(app), "post", "/api/auth/confirmar-email", { token: "x".repeat(40) + i })).status);
    expect(rs.slice(0, 20).every((s) => s === 400)).toBe(true);
    expect(rs[20]).toBe(429);
  });

  it("guarda e-mail e telefone cifrados e nunca devolve a senha", async () => {
    const { usuario } = await criarConta(app, DADOS);
    const linha = await prisma.usuario.findUnique({ where: { id: usuario.id } });
    expect(linha.emailCifrado).not.toContain("ana@teste.com");
    expect(linha.senhaHash).not.toContain(DADOS.senha);
    expect(Object.keys(usuario).sort()).toEqual(["criadoEm", "email", "faixaEtaria", "id", "nome", "telefone"]);
  });

  it("recusa dados inválidos campo a campo", async () => {
    const res = await chamar(request(app), "post", "/api/auth/cadastro", { nome: "A", email: "x", senha: "1" });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.campos).sort()).toEqual(["email", "nome", "senha"]);
  });

  it("ataque: nome com link, HTML ou números não passa (o nome vai nos e-mails)", async () => {
    for (const nome of ["www.golpe-pix.com/premio", "golpe.com", "<b>Ana</b>", "Ana 123", "Clique: http"]) {
      const res = await chamar(request(app), "post", "/api/auth/cadastro", { ...DADOS, nome });
      expect(res.status, nome).toBe(400);
      expect(res.body.campos.nome).toBe("Use só letras no nome.");
    }
    for (const nome of ["Maria S. Souza", "José da Silva-Júnior", "Ana D'Ávila", "João Jr."]) {
      expect((await chamar(request(app), "post", "/api/auth/cadastro", { ...DADOS, nome }, `10.0.0.${nome.length}`)).status, nome).toBe(202);
    }
  });

  it("ataque: muitos cadastros para o mesmo e-mail, de redes diferentes, mandam no máximo 3 e-mails por hora", async () => {
    for (let i = 1; i <= 6; i++) await cadastrar({ ...DADOS, email: "alvo@teste.com" }, `2001:db8:${i}::1`, undefined, i <= 3 ? 10000 : 300);
    await esperarSegundoPlano();
    expect(enviados.filter((e) => e.para === "alvo@teste.com")).toHaveLength(3);
  });

  it("salva a cápsula do cadastro mesmo com o link aberto em outro aparelho (outra rede)", async () => {
    const capsula = await gerarCapsula(request(app), undefined, REDE_A);
    const { token } = await cadastrar({ ...DADOS, capsulaPendente: capsula.id }, REDE_A);

    const celular = request.agent(app);
    const res = await chamar(celular, "post", "/api/auth/confirmar-email", { token, senha: DADOS.senha }, REDE_B);
    expect(res.body.capsulaSalva).toBe(capsula.id);
    expect(res.body.usuario.faixaEtaria).toBe("25a34");
    const lista = await chamar(celular, "get", "/api/capsulas", undefined, REDE_B);
    expect(lista.body.capsulas.map((c) => c.id)).toEqual([capsula.id]);
  });

  it("não salva a cápsula de outra pessoa (gerada em outra rede)", async () => {
    const alheia = await gerarCapsula(request(app), undefined, REDE_B);
    const { token } = await cadastrar({ ...DADOS, capsulaPendente: alheia.id }, REDE_A);
    const res = await chamar(request.agent(app), "post", "/api/auth/confirmar-email", { token, senha: DADOS.senha }, REDE_A);
    expect(res.status).toBe(200);
    expect(res.body.capsulaSalva).toBeNull();
    expect((await prisma.capsula.findUnique({ where: { id: alheia.id } })).usuarioId).toBeNull();
  });
});

describe("login e sessão", () => {
  it("mesma mensagem para e-mail inexistente e senha errada", async () => {
    await criarConta(app, DADOS);
    const senhaErrada = await chamar(request(app), "post", "/api/auth/login", { email: DADOS.email, senha: "errada-123" });
    const semConta = await chamar(request(app), "post", "/api/auth/login", { email: "ninguem@teste.com", senha: "errada-123" });
    expect(senhaErrada.status).toBe(401);
    expect(semConta.status).toBe(401);
    expect(senhaErrada.body).toEqual(semConta.body);
  });

  it("entra, mostra quem está logado e sai", async () => {
    await criarConta(app, DADOS);
    const agente = request.agent(app);
    const login = await chamar(agente, "post", "/api/auth/login", { email: "ANA@teste.com ", senha: DADOS.senha });
    expect(login.status).toBe(200);
    const cookie = login.headers["set-cookie"][0];
    expect(cookie).toMatch(/^sessao=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect((await chamar(agente, "get", "/api/auth/eu")).body.usuario.nome).toBe("Ana Teste");
    await chamar(agente, "post", "/api/auth/logout", {});
    expect((await chamar(agente, "get", "/api/auth/eu")).body.usuario).toBeNull();
  });

  it("cookie de sessão adulterado ou de conta apagada não vale", async () => {
    const { agente, usuario } = await criarConta(app, DADOS);
    const falso = await request(app).get("/api/auth/eu").set("Cookie", "sessao=eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.");
    expect(falso.body.usuario).toBeNull();
    await prisma.usuario.delete({ where: { id: usuario.id } });
    expect((await chamar(agente, "get", "/api/auth/eu")).body.usuario).toBeNull();
  });

  it("\"Sair\" invalida aquele login no servidor (cookie copiado não serve mais) e os outros aparelhos continuam", async () => {
    await criarConta(app, DADOS);
    const entrar = async (rede) => (await chamar(request(app), "post", "/api/auth/login", DADOS, rede)).headers["set-cookie"][0].split(";")[0];
    const computador = await entrar(REDE_A);
    const celular = await entrar(REDE_B);
    const eu = (cookie) => request(app).get("/api/auth/eu").set("Cookie", cookie).then((r) => r.body.usuario);

    // alguém copiou o cookie do computador antes de a pessoa sair
    const copiado = computador;
    const saida = await request(app).post("/api/auth/logout").set("Cookie", computador).send({});
    expect(saida.headers["set-cookie"][0]).toMatch(/^sessao=;/);
    expect(await eu(copiado)).toBeNull();
    expect(await eu(celular)).toMatchObject({ email: "ana@teste.com" });
    expect(await prisma.sessaoEncerrada.count()).toBe(1);

    // sair de novo com o mesmo cookie, sem cookie ou com cookie inválido não dá erro
    expect((await request(app).post("/api/auth/logout").set("Cookie", copiado).send({})).status).toBe(200);
    expect((await request(app).post("/api/auth/logout").send({})).status).toBe(200);
    expect((await request(app).post("/api/auth/logout").set("Cookie", "sessao=lixo").send({})).status).toBe(200);
  });

  it("token antigo, sem id de sessão, não vale (pede para entrar de novo)", async () => {
    const { usuario } = await criarConta(app, DADOS);
    const antigo = jwt.sign({ sub: usuario.id, v: 0 }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: 3600 });
    const res = await request(app).get("/api/auth/eu").set("Cookie", `sessao=${antigo}`);
    expect(res.body.usuario).toBeNull();
    // token sem id também não entra na lista ao sair
    expect((await request(app).post("/api/auth/logout").set("Cookie", `sessao=${antigo}`).send({})).status).toBe(200);
    expect(await prisma.sessaoEncerrada.count()).toBe(0);
  });

  it("a limpeza tira da lista as sessões cujo token já venceu", async () => {
    await prisma.sessaoEncerrada.createMany({
      data: [{ jti: "vencida", expiraEm: new Date(Date.now() - 1000) }, { jti: "valendo", expiraEm: new Date(Date.now() + 60000) }]
    });
    expect(await limparSessoesEncerradas()).toBe(1);
    expect((await prisma.sessaoEncerrada.findMany()).map((s) => s.jti)).toEqual(["valendo"]);
  });

  it("10 senhas erradas bloqueiam a rede por 15 min (o limite fica no banco); acertar não conta", async () => {
    await criarConta(app, DADOS);
    for (let i = 0; i < 3; i++) {
      expect((await chamar(request(app), "post", "/api/auth/login", DADOS)).status).toBe(200);
    }
    for (let i = 0; i < 10; i++) {
      await chamar(request(app), "post", "/api/auth/login", { ...DADOS, senha: "errada-123" });
    }
    const bloqueado = await chamar(request(app), "post", "/api/auth/login", DADOS);
    expect(bloqueado.status).toBe(429);
    expect(bloqueado.headers["retry-after"]).toBeDefined();
    expect(bloqueado.body.tenteNovamenteEmSegundos).toBeGreaterThan(0);
    // outra rede continua entrando
    expect((await chamar(request(app), "post", "/api/auth/login", DADOS, REDE_B)).status).toBe(200);
    expect(await prisma.limiteTentativa.count()).toBeGreaterThan(0);
  });

  it("senhas erradas vindas de muitas redes: depois de 20 o e-mail fica bloqueado por 15 min", async () => {
    await criarConta(app, DADOS);
    for (let i = 1; i <= 20; i++) {
      await chamar(request(app), "post", "/api/auth/login", { ...DADOS, senha: "errada-123" }, `10.0.0.${i}`);
    }
    expect((await chamar(request(app), "post", "/api/auth/login", DADOS, "10.0.1.1")).status).toBe(429);
    // outro e-mail, da mesma rede, não é afetado
    expect((await chamar(request(app), "post", "/api/auth/login", { email: "outra@teste.com", senha: "x-123456" }, "10.0.1.1")).status).toBe(401);
  });
});

describe("esqueci a senha", () => {
  it("resposta sempre igual; o link só vai se a conta existir", async () => {
    await criarConta(app, DADOS);
    enviados.length = 0;
    const comConta = await pedirRedefinicao(DADOS.email);
    const semConta = await pedirRedefinicao("ninguem@teste.com", REDE_A, 300);
    expect(comConta.res.body).toEqual(semConta.res.body);
    expect(comConta.email).toBeDefined();
    expect(semConta.email).toBeUndefined();
    expect(enviados.filter((e) => e.tipo === "redefinicao")).toHaveLength(1);
  });

  it("o link troca a senha uma vez só e derruba as sessões", async () => {
    const { agente } = await criarConta(app, DADOS);
    const token = tokenDoLink((await pedirRedefinicao(DADOS.email)).email.link);

    expect((await chamar(request(app), "post", "/api/auth/redefinir-senha", { token, novaSenha: "nova-senha-456" })).status).toBe(200);
    expect((await chamar(request(app), "post", "/api/auth/redefinir-senha", { token, novaSenha: "outra-senha-789" })).status).toBe(400);
    expect((await chamar(agente, "get", "/api/auth/eu")).body.usuario).toBeNull();
    expect((await chamar(request(app), "post", "/api/auth/login", { email: DADOS.email, senha: "nova-senha-456" })).status).toBe(200);
  });

  it("o link do 'esqueci a senha' confirma o e-mail de um cadastro pendente", async () => {
    await cadastrar(DADOS);
    const token = tokenDoLink((await pedirRedefinicao(DADOS.email)).email.link);
    await chamar(request(app), "post", "/api/auth/redefinir-senha", { token, novaSenha: "nova-senha-456" });
    expect((await chamar(request(app), "post", "/api/auth/login", { email: DADOS.email, senha: "nova-senha-456" })).status).toBe(200);
  });

  it("3 pedidos por hora por rede", async () => {
    for (let i = 0; i < 3; i++) await chamar(request(app), "post", "/api/auth/esqueci-senha", { email: "a@teste.com" });
    expect((await chamar(request(app), "post", "/api/auth/esqueci-senha", { email: "a@teste.com" })).status).toBe(429);
  });
});

describe("proteções gerais", () => {
  it("só aceita escrita em JSON (proteção contra CSRF)", async () => {
    const res = await request(app).post("/api/auth/login").set("Content-Type", "application/x-www-form-urlencoded").send("email=a&senha=b");
    expect(res.status).toBe(415);
  });

  it("JSON quebrado e corpo grande demais", async () => {
    const quebrado = await request(app).post("/api/auth/login").set("Content-Type", "application/json").send("{ quebrado");
    expect(quebrado.status).toBe(400);
    const grande = await request(app).post("/api/auth/login").send({ email: "a@b.com", senha: "x".repeat(60 * 1024) });
    expect(grande.status).toBe(413);
  });

  it("rotas que não existem (ex.: /api/admin) respondem 404 sem detalhes", async () => {
    for (const rota of ["/api/admin", "/api/usuarios", "/api/auth/admin"]) {
      const res = await request(app).get(rota);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ erro: "Rota não encontrada." });
    }
  });

  it("manda os cabeçalhos de segurança (helmet) e não diz que é Express", async () => {
    const res = await request(app).get("/api/auth/eu");
    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-security-policy"]).toBeDefined();
  });

  it("CORS só libera o endereço do front", async () => {
    const outro = await request(app).get("/api/auth/eu").set("Origin", "https://site-malicioso.com");
    expect(outro.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
  });
});
