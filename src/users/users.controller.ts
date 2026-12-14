import { Controller, Get, Post, Body, Patch, Param, Delete, Query, UseGuards } from "@nestjs/common";
import { ApiTags, ApiOperation, ApiResponse, ApiParam } from "@nestjs/swagger";
import { UsersService } from "./users.service";
import { UserDto } from "./dto/user.dto";
import { UserQueryDto } from "./dto/user-query.dto";
import { CurrentUser } from "../../libs/common/src/auth/decorators/current-user.decorator";
import { AuthenticatedUser } from "../../libs/common/src/interfaces/authenticated-user.interface";
import { JwtAuthGuard } from "../../libs/common/src/jwt-auth/guards/jwt-auth.guard";
import { StokvelService } from "../stokvel/stokvel.service";

@ApiTags("users") // Groups these endpoints in the UI
@Controller("users")
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly stokvelService: StokvelService
  ) {}

  @Post()
  @ApiOperation({ summary: "Create a new user" })
  @ApiResponse({ status: 201, description: "User created successfully." })
  create(@Body() userDto: UserDto) {
    return this.usersService.create(userDto);
  }

  @Get()
  @ApiOperation({ summary: "Retrieve all users with pagination and search" })
  @ApiResponse({ status: 200, description: "List of users with metadata." })
  findAll(@Query() query: UserQueryDto) {
    return this.usersService.findAll(query);
  }

  @Get("me/invites")
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: "Get the current user's stokvel invites" })
  @ApiResponse({ status: 200, description: "Invites for the authenticated user" })
  getMyInvites(@CurrentUser() user: AuthenticatedUser) {
    return this.stokvelService.getInvitesForUser(user._id);
  }

  @Get("me/sent-invites")
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: "Get the current user's sent stokvel invites" })
  @ApiResponse({ status: 200, description: "Invites sent by the authenticated user" })
  getMySentInvites(@CurrentUser() user: AuthenticatedUser) {
    return this.stokvelService.getSentInvitesForUser(user._id);
  }

  @Get(":id")
  @ApiOperation({ summary: "Get a single user by ID or email" })
  @ApiParam({ name: "id", description: "The unique custom string ID or email of the user" })
  @ApiResponse({ status: 200, description: "User found." })
  @ApiResponse({ status: 404, description: "User not found." })
  findOne(@Param("id") id: string) {
    return this.usersService.findOne(id);
  }

  @Patch(":id")
  @ApiOperation({ summary: "Update a user" })
  @ApiParam({ name: "id", description: "The ID of the user to update" })
  @ApiResponse({ status: 200, description: "User updated successfully." })
  update(@Param("id") id: string, @Body() userDto: UserDto) {
    return this.usersService.update(id, userDto);
  }

  @Delete(":id")
  @ApiOperation({ summary: "Deactivate a user account (Soft Delete)" })
  @ApiParam({ name: "id", description: "The ID of the user to deactivate" })
  @ApiResponse({ status: 200, description: "User account marked as inactive." })
  remove(@Param("id") id: string) {
    return this.usersService.remove(id);
  }
}
