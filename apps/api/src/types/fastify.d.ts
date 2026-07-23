import type { AuthenticatedAdmin, AuthenticatedGuest } from "../common/auth/auth.types";

declare module "fastify" {
  interface FastifyRequest {
    user?: AuthenticatedAdmin | AuthenticatedGuest;
  }
}
