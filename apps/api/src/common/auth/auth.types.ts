export interface AuthenticatedAdmin {
  sub: string;
  email: string;
  organizationId: string;
  membershipId: string;
  permissions: string[];
  tokenType: "access";
}

export interface AuthenticatedGuest {
  sub: string;
  organizationId: string;
  locationId: string;
  deviceId: string;
  tokenType: "guest";
}

export interface RequestMetadata {
  ipAddress?: string;
  userAgent?: string;
}
