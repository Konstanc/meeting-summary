import { Body, Controller, Delete, Inject, Patch, Put, UseGuards } from "@nestjs/common";
import type { MeResponse } from "@meeting-summary/shared";
import { CurrentUser } from "../auth/current-user.decorator";
import { SessionGuard } from "../auth/session.guard";
import type { UserRow } from "../db/schema";
import { CredentialsService } from "../providers/credentials.service";
import { MeResponseService } from "./me-response.service";
import { UsersService } from "./users.service";

@Controller("users")
@UseGuards(SessionGuard)
export class UsersController {
  constructor(
    @Inject(UsersService) private readonly usersService: UsersService,
    @Inject(CredentialsService) private readonly credentials: CredentialsService,
    @Inject(MeResponseService) private readonly meResponse: MeResponseService,
  ) {}

  @Patch("me")
  updateMe(@CurrentUser() user: UserRow, @Body() body: unknown): Promise<MeResponse> {
    return this.usersService.updateProfile(user.id, body);
  }

  @Put("me/provider-key")
  async putProviderKey(
    @CurrentUser() user: UserRow,
    @Body() body: unknown,
  ): Promise<MeResponse> {
    await this.credentials.saveKey(user.id, body);
    return this.meResponse.build(user.id);
  }

  @Delete("me/provider-key")
  async deleteProviderKey(@CurrentUser() user: UserRow): Promise<MeResponse> {
    await this.credentials.deleteKey(user.id);
    return this.meResponse.build(user.id);
  }
}
