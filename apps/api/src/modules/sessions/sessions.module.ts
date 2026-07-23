import { Module } from "@nestjs/common";
import { RouterIntegrationModule } from "../../integrations/router/router-integration.module";
import { SessionsController } from "./sessions.controller";
import { SessionsService } from "./sessions.service";

@Module({
  imports: [RouterIntegrationModule],
  controllers: [SessionsController],
  providers: [SessionsService],
})
export class SessionsModule {}
