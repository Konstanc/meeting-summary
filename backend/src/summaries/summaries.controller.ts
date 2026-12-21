import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import type { SummaryResponse } from "@meeting-summary/shared";
import { CurrentUser } from "../auth/current-user.decorator";
import { SessionGuard } from "../auth/session.guard";
import { getRequestId } from "../common/http/request-id.middleware";
import type { UserRow } from "../db/schema";
import { SummariesService } from "./summaries.service";

@Controller("summaries")
@UseGuards(SessionGuard)
export class SummariesController {
  constructor(@Inject(SummariesService) private readonly summariesService: SummariesService) {}

  @Post()
  @HttpCode(200)
  summarize(
    @CurrentUser() user: UserRow,
    @Body() body: unknown,
    @Req() req: Request,
  ): Promise<SummaryResponse> {
    return this.summariesService.summarize(user, body, { requestId: getRequestId(req) });
  }
}
