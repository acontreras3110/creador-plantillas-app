export const env = {
  corsOrigins: (process.env.CORS_ORIGINS ?? "http://localhost:5173").split(","),
};

/** La define el propio Lambda: activa los ajustes que solo hacen falta allí (Chromium, pool). */
export const inLambda = () => Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME);
