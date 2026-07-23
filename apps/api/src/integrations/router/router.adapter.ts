export interface RouterAccessGrant {
  sessionId: string;
  macAddress: string;
  expiresAt: Date;
}

export interface SimulatedRouterHealth {
  routerId: string;
  status: "ACTIVE" | "INACTIVE";
  checkedAt: Date;
  mode: "SIMULATED";
  detail: string;
}

export interface RouterAdapter {
  grantAccess(grant: RouterAccessGrant): Promise<void>;
  revokeAccess(sessionId: string): Promise<void>;
  checkAccess(sessionId: string): Promise<boolean>;
  reconcileExpiredSessions(organizationId?: string): Promise<number>;
  checkRouterHealth(routerId: string): Promise<SimulatedRouterHealth>;
}
