import { Body, Controller, Delete, Inject, Param, Patch, Put, UseGuards } from "@nestjs/common";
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

  @Put("me/provider-keys/:provider")
  async putProviderKey(
    @CurrentUser() user: UserRow,
    @Param("provider") provider: string,
    @Body() body: unknown,
  ): Promise<MeResponse> {
    await this.credentials.saveKey(user.id, provider, body);
    return this.meResponse.build(user.id);
  }

  @Delete("me/provider-keys/:provider")
  async deleteProviderKey(
    @CurrentUser() user: UserRow,
    @Param("provider") provider: string,
  ): Promise<MeResponse> {
    await this.credentials.deleteKey(user.id, provider);
    return this.meResponse.build(user.id);
  }
}
