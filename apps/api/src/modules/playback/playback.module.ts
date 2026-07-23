import { Module } from "@nestjs/common";
import { RouterIntegrationModule } from "../../integrations/router/router-integration.module";
import { AuthModule } from "../auth/auth.module";
import { PortalModule } from "../portal/portal.module";
import { PlaybackController } from "./playback.controller";

@Module({
  imports: [AuthModule, RouterIntegrationModule, PortalModule],
  controllers: [PlaybackController],
})
export class PlaybackModule {}
