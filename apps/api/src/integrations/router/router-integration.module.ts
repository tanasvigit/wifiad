import { Module } from "@nestjs/common";
import { SimulatedRouterAdapter } from "./simulated-router.adapter";

@Module({
  providers: [SimulatedRouterAdapter],
  exports: [SimulatedRouterAdapter],
})
export class RouterIntegrationModule {}
