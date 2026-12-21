import { CanActivate, ExecutionContext, Inject, Injectable } from "@nestjs/common";
import type { Request } from "express";
import { AppError } from "../common/errors/app-error";
import type { UserRow } from "../db/schema";
import { readSessionToken } from "./cookies";
import { SessionService } from "./session.service";

export interface AuthenticatedRequest extends Request {
  user?: UserRow;
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(@Inject(SessionService) private readonly sessions: SessionService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = readSessionToken(req);
    if (!token) {
      throw new AppError("UNAUTHENTICATED");
    }
    const user = await this.sessions.getUserByToken(token);
    if (!user) {
      throw new AppError("UNAUTHENTICATED");
    }
    req.user = user;
    return true;
  }
}
