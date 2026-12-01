// Hash e cifra dos dados pessoais (RNF005 / LGPD)
import { describe, it, expect } from "vitest";
import {
  hashIp, redeDoIp, hashEmail, normalizarEmail, cifrar, decifrar, gerarTokenAleatorio, hashToken
} from "../../db/cripto.js";

describe("cripto", () => {
  it("o IP nunca é guardado aberto: vira um hash estável", () => {
    const hash = hashIp("203.0.113.10");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain("203");
    expect(hashIp("203.0.113.10")).toBe(hash);
    expect(hashIp("203.0.113.11")).not.toBe(hash);
    expect(hashIp(undefined)).toBe(hashIp("desconhecido"));
  });

  it("IPv6: todos os endereços do mesmo bloco /64 contam como a mesma rede", () => {
    expect(redeDoIp("2001:db8:abcd:12::1")).toBe("2001:db8:abcd:12::/64");
    expect(redeDoIp("2001:0db8:abcd:0012:ffff:1:2:3")).toBe("2001:db8:abcd:12::/64");
    expect(redeDoIp("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(redeDoIp("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
    expect(redeDoIp("::1")).toBe("0:0:0:0::/64");
    expect(redeDoIp("::ffff:203.0.113.10")).toBe("203.0.113.10");
    expect(redeDoIp("203.0.113.10")).toBe("203.0.113.10");
    expect(redeDoIp(undefined)).toBe("desconhecido");
    expect(hashIp("2001:db8:abcd:12::1")).toBe(hashIp("2001:db8:abcd:12::ffff"));
    expect(hashIp("2001:db8:abcd:12::1")).not.toBe(hashIp("2001:db8:abcd:13::1"));
  });

  it("o e-mail é comparado sem espaços e sem diferença de maiúsculas", () => {
    expect(normalizarEmail("  Ana@Teste.COM ")).toBe("ana@teste.com");
    expect(hashEmail("Ana@Teste.com")).toBe(hashEmail(" ana@teste.com"));
  });

  it("cifra e decifra (AES-256-GCM) com IV aleatório", () => {
    const a = cifrar("ana@teste.com");
    const b = cifrar("ana@teste.com");
    expect(a).toMatch(/^v1:/);
    expect(a).not.toBe(b); // o mesmo texto gera cifras diferentes
    expect(a).not.toContain("ana");
    expect(decifrar(a)).toBe("ana@teste.com");
    expect(decifrar(null)).toBeNull();
  });

  it("detecta dado cifrado alterado no banco", () => {
    const cifrado = cifrar("51999990000");
    const dados = Buffer.from(cifrado.slice(3), "base64");
    dados[dados.length - 1] ^= 1;
    expect(() => decifrar("v1:" + dados.toString("base64"))).toThrow();
    expect(() => decifrar("v2:abc")).toThrow("Formato de dado cifrado desconhecido.");
  });

  it("gera tokens longos e guarda só o hash", () => {
    const token = gerarTokenAleatorio();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(gerarTokenAleatorio()).not.toBe(token);
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).toBe(hashToken(token));
  });
});
