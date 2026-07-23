import { Module } from "@nestjs/common";
import { PortalModule } from "../portal/portal.module";
import { AdminOperationsController } from "./admin-operations.controller";

@Module({
  imports: [PortalModule],
  controllers: [AdminOperationsController],
})
export class AdminOperationsModule {}
