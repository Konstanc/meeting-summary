import { Controller, Get } from "@nestjs/common";
import type { HealthResponse } from "@meeting-summary/shared";

@Controller()
export class HealthController {
  @Get("health")
  getHealth(): HealthResponse {
    return { status: "ok" };
  }
}
