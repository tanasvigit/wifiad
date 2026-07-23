import { Controller, Get, Param, Post, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { RequirePermissions } from "../../common/auth/permissions.decorator";
import type { AuthenticatedAdmin } from "../../common/auth/auth.types";
import { SessionsService } from "./sessions.service";

@Controller("sessions")
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  @Get()
  @RequirePermissions("users:read")
  list(@Req() request: FastifyRequest) {
    const identity = request.user as AuthenticatedAdmin;
    return this.sessions.listActive(identity.organizationId);
  }

  @Post("reconcile")
  @RequirePermissions("users:write")
  reconcile(@Req() request: FastifyRequest) {
    const identity = request.user as AuthenticatedAdmin;
    return this.sessions.reconcileExpired(identity.organizationId);
  }

  @Post(":id/revoke")
  @RequirePermissions("users:write")
  revoke(@Param("id") id: string, @Req() request: FastifyRequest) {
    const identity = request.user as AuthenticatedAdmin;
    return this.sessions.revoke(id, identity.organizationId);
  }
}
