// E-mails (email.js de verdade, sem o simulado de testes/setup.js)
import { describe, it, expect, vi } from "vitest";

describe("sem SMTP configurado", () => {
  it("mostra o e-mail no terminal em vez de enviar", async () => {
    const real = await vi.importActual("../../email.js");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await real.enviarLinkConfirmacao({ para: "a@teste.com", nome: "Ana Teste", link: "http://localhost:5173/confirmar-email?token=abc" });
    expect(log.mock.calls.flat().join(" ")).toContain("confirmar-email?token=abc");
  });
});

describe("em produção sem SMTP", () => {
  it("não mostra o e-mail nem o link no log (só avisa) e a falha chega a quem chamou", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.resetModules();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});
    const real = await vi.importActual("../../email.js");
    vi.unstubAllEnvs();
    await expect(real.enviarLinkRedefinicao({ para: "ana@teste.com", nome: "Ana", link: "http://x/redefinir-senha?token=segredo" }))
      .rejects.toThrow("SMTP não configurado");
    const tudo = [...log.mock.calls, ...erro.mock.calls].flat().join(" ");
    expect(tudo).not.toContain("token=segredo");
    expect(tudo).not.toContain("ana@teste.com");
    expect(tudo).toContain("SMTP_USER e SMTP_PASS não configurados");
  });
});

describe("com SMTP", () => {
  it("envia texto e HTML, com o nome escapado (sem script no e-mail)", async () => {
    const sendMail = vi.fn(async () => {});
    vi.doMock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail }) } }));
    process.env.SMTP_USER = "capsula@teste.com";
    process.env.SMTP_PASS = "senha-de-app";
    vi.resetModules();
    const real = await vi.importActual("../../email.js");
    process.env.SMTP_USER = "";
    process.env.SMTP_PASS = "";

    const nome = "<script>alert(1)</script> Silva";
    await real.enviarLinkRedefinicao({ para: "a@teste.com", nome, link: "http://x/redefinir-senha?token=1" });
    await real.enviarLinkConfirmacao({ para: "a@teste.com", nome, link: "http://x/confirmar-email?token=2" });
    await real.enviarAvisoContaExistente({ para: "a@teste.com", nome, linkEntrar: "http://x/login", linkSenha: "http://x/esqueci-senha" });
    await real.enviarLinkTrocaEmail({ para: "b@teste.com", nome, link: "http://x/confirmar-email?token=3" });
    await real.enviarLinkTrocaSenha({ para: "a@teste.com", nome, link: "http://x/confirmar-senha?token=4" });
    await real.enviarAvisoEmailTrocado({ para: "a@teste.com", nome });

    expect(sendMail).toHaveBeenCalledTimes(6);
    for (const [mensagem] of sendMail.mock.calls) {
      expect(mensagem.html).not.toContain("<script>");
      expect(mensagem.html).toContain("&lt;script&gt;");
      expect(mensagem.from).toBeTruthy();
    }
    expect(sendMail.mock.calls[4][0].subject).toBe("Confirme a troca de senha na Cápsula");
    expect(sendMail.mock.calls[4][0].text).toContain("30 minutos");
    expect(sendMail.mock.calls[1][0].text).toContain("2 horas");
    vi.doUnmock("nodemailer");
  });
});
