import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PERMISSIONS_KEY } from "./permissions.decorator";
import type { AuthenticatedAdmin } from "./auth.types";
import type { FastifyRequest } from "fastify";

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required?.length) return true;

    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const identity = request.user as AuthenticatedAdmin | undefined;
    if (
      !identity ||
      !required.every((permission) => identity.permissions.includes(permission))
    ) {
      throw new ForbiddenException("Insufficient permission");
    }

    return true;
  }
}
