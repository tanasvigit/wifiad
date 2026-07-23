import { Module } from "@nestjs/common";
import { RouterIntegrationModule } from "../../integrations/router/router-integration.module";
import { AuthModule } from "../auth/auth.module";
import { AdPlaylistService } from "./ad-playlist.service";
import { PortalController } from "./portal.controller";
import { PortalService } from "./portal.service";
import { PushNotificationService } from "./push-notification.service";

@Module({
  imports: [AuthModule, RouterIntegrationModule],
  controllers: [PortalController],
  providers: [PortalService, PushNotificationService, AdPlaylistService],
  exports: [PushNotificationService, AdPlaylistService],
})
export class PortalModule {}
