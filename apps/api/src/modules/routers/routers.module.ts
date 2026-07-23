import { Module } from "@nestjs/common";
import { RouterIntegrationModule } from "../../integrations/router/router-integration.module";
import { RoutersController } from "./routers.controller";

@Module({
  imports: [RouterIntegrationModule],
  controllers: [RoutersController],
})
export class RoutersModule {}
