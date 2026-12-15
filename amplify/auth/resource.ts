import { defineAuth } from "@aws-amplify/backend";

/** Cognito: registro e inicio de sesión con email (código de verificación por correo). */
export const auth = defineAuth({
  loginWith: { email: true },
});
