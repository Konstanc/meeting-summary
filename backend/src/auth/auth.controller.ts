import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import type { Request, Response } from "express";
import type { MeResponse } from "@meeting-summary/shared";
import type { UserRow } from "../db/schema";
import { AuthService } from "./auth.service";
import { CurrentUser } from "./current-user.decorator";
import { SessionGuard } from "./session.guard";

@Controller("auth")
export class AuthController {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  @Post("register")
  register(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ): Promise<MeResponse> {
    return this.authService.register(body, res);
  }

  @Post("login")
  @HttpCode(200)
  login(@Body() body: unknown, @Res({ passthrough: true }) res: Response): Promise<MeResponse> {
    return this.authService.login(body, res);
  }

  @Post("logout")
  @HttpCode(204)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.authService.logout(req, res);
  }

  @Get("me")
  @UseGuards(SessionGuard)
  me(@CurrentUser() user: UserRow): Promise<MeResponse> {
    return this.authService.me(user);
  }
}
