import { defineStorage } from "@aws-amplify/backend";

/**
 * S3 para los PDF generados. `{entity_id}` = identityId del usuario en el Identity Pool: IAM solo le
 * deja tocar SU carpeta. Sin reglas de invitado ni de otros usuarios.
 */
export const storage = defineStorage({
  name: "plantillasPdf",
  access: (allow) => ({
    "pdfs/{entity_id}/*": [allow.entity("identity").to(["read", "write", "delete"])],
  }),
});
