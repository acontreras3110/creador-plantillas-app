/** Origen sin espacios ni barra final (el navegador nunca la manda en `Origin`). */
const clean = (origin: string) => origin.trim().replace(/\/+$/, "");

export const env = {
  corsOrigins: (process.env.CORS_ORIGINS ?? "http://localhost:5173").split(",").map(clean).filter(Boolean),
};

/** La define el propio Lambda: activa los ajustes que solo hacen falta allí (Chromium, pool). */
export const inLambda = () => Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME);
