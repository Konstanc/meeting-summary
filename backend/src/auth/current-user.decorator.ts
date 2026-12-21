import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import type { UserRow } from "../db/schema";
import type { AuthenticatedRequest } from "./session.guard";

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): UserRow => {
  const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
  if (!req.user) {
    throw new Error("CurrentUser used without SessionGuard");
  }
  return req.user;
});
