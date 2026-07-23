import { Injectable } from "@nestjs/common";
import { AuditAction, Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";

export interface CreateAuditEvent {
  organizationId?: string;
  actorId?: string;
  action: AuditAction;
  module: string;
  entityType: string;
  entityId?: string;
  oldValue?: Prisma.InputJsonValue;
  newValue?: Prisma.InputJsonValue;
  ipAddress?: string;
  userAgent?: string;
  correlationId?: string;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(event: CreateAuditEvent): Promise<void> {
    await this.prisma.auditLog.create({ data: event });
  }
}
