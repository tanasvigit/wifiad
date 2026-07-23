import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { AuthService } from "../../modules/auth/auth.service";

@Injectable()
export class GuestJwtAuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const token = request.headers.authorization?.startsWith("Bearer ")
      ? request.headers.authorization.slice(7)
      : undefined;
    if (!token) throw new UnauthorizedException("Missing guest bearer token");
    const identity = await this.authService.verifyAccessToken(token);
    if (identity.tokenType !== "guest")
      throw new UnauthorizedException("Guest access token required");
    request.user = identity;
    return true;
  }
}
