import { afterEach, describe, expect, it, vi } from "vitest";
import { poolConfig } from "@/db/config";
import { chromiumArgs } from "@/lib/pdf";
import { loadDatabaseUrl } from "@/lib/secrets";

const local = "postgres://app:app@db:5432/app";
const neon = "postgresql://u:p%40ss@ep-x-pooler.us-east-1.aws.neon.tech/db";

afterEach(() => vi.unstubAllEnvs());

describe("pool de Postgres", () => {
  it("fuera de Lambda no toca una conexión local", () => {
    expect(poolConfig(local, false)).toEqual({ connectionString: local });
  });

  it("en Lambda es pequeño", () => {
    expect(poolConfig(local, true)).toMatchObject({ max: 2, idleTimeoutMillis: 5_000 });
  });

  it("verifica el certificado con Neon sin estropear la contraseña", () => {
    expect(poolConfig(neon, true).connectionString).toBe(`${neon}?sslmode=verify-full`);
    expect(poolConfig(`${neon}?sslmode=require`, true).connectionString).toBe(`${neon}?sslmode=verify-full`);
  });

  it("respeta sslmode=disable", () => {
    expect(poolConfig(`${local}?sslmode=disable`, false).connectionString).toBe(`${local}?sslmode=disable`);
  });
});

describe("Chromium", () => {
  it("solo en Lambda usa un único proceso", () => {
    vi.stubEnv("AWS_LAMBDA_FUNCTION_NAME", "");
    expect(chromiumArgs()).not.toContain("--single-process");
    vi.stubEnv("AWS_LAMBDA_FUNCTION_NAME", "api");
    expect(chromiumArgs()).toContain("--single-process");
  });
});

describe("DATABASE_URL desde SSM", () => {
  const client = (value?: string) => ({ send: vi.fn().mockResolvedValue({ Parameter: { Value: value } }) });

  it("sin DATABASE_URL_PARAM no llama a AWS", async () => {
    vi.stubEnv("DATABASE_URL_PARAM", "");
    const ssm = client(neon);
    await loadDatabaseUrl(ssm);
    expect(ssm.send).not.toHaveBeenCalled();
  });

  it("lee el parámetro descifrado", async () => {
    vi.stubEnv("DATABASE_URL_PARAM", "/app/url");
    vi.stubEnv("DATABASE_URL", "");
    const ssm = client(neon);
    await loadDatabaseUrl(ssm);
    expect(process.env.DATABASE_URL).toBe(neon);
    expect(ssm.send.mock.calls[0]?.[0].input).toEqual({ Name: "/app/url", WithDecryption: true });
  });

  it("falla si el parámetro está vacío", async () => {
    vi.stubEnv("DATABASE_URL_PARAM", "/app/url");
    vi.stubEnv("DATABASE_URL", "");
    await expect(loadDatabaseUrl(client(""))).rejects.toMatchObject({ name: "EmptyParameterError" });
  });
});
