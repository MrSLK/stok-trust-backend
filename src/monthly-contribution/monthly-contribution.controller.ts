import { CurrentUser } from "../../libs/common/src/auth/decorators/current-user.decorator";
import { AuthenticatedUser } from "../../libs/common/src/interfaces/authenticated-user.interface";
import { JwtAuthGuard } from "../../libs/common/src/jwt-auth/guards/jwt-auth.guard";
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { memoryStorage } from "multer";
import { MonthlyContributionService } from "./monthly-contribution.service";
import { CreateMonthlyContributionDto } from "./dto/create-monthly-contribution.dto";
import { ReviewMonthlyContributionDto } from "./dto/review-monthly-contribution.dto";

const MAX_PROOF_SIZE = 10 * 1024 * 1024;

@ApiTags("Monthly contributions")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller("monthly-contribution")
export class MonthlyContributionController {
  constructor(private readonly monthlyContributionService: MonthlyContributionService) {}

  @Get("me")
  @ApiOperation({ summary: "Get the authenticated user's contribution activity" })
  @ApiResponse({ status: 200, description: "Contribution activity returned" })
  getMyPayments(@CurrentUser() user: AuthenticatedUser) {
    return this.monthlyContributionService.getForUser(user._id);
  }

  @Get("stokvel/:stokvelId")
  @ApiOperation({ summary: "Get contribution activity for a stokvel" })
  @ApiResponse({ status: 200, description: "Stokvel contribution activity returned" })
  @ApiResponse({ status: 403, description: "User is not an active stokvel member" })
  getForStokvel(@Param("stokvelId") stokvelId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.monthlyContributionService.getForStokvel(stokvelId, user._id);
  }

  @Post()
  @UseInterceptors(
    FileInterceptor("proof", {
      storage: memoryStorage(),
      limits: { fileSize: MAX_PROOF_SIZE }
    })
  )
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @ApiConsumes("multipart/form-data")
  @ApiOperation({ summary: "Create a monthly contribution and submit its PDF proof" })
  @ApiBody({
    schema: {
      type: "object",
      required: ["stokvelId", "month", "amount", "datePaid", "proof"],
      properties: {
        stokvelId: { type: "string" },
        month: { type: "string", example: "2026-11" },
        amount: { type: "number", example: 500 },
        datePaid: { type: "string", format: "date", example: "2026-11-30" },
        proof: { type: "string", format: "binary" }
      }
    }
  })
  @ApiResponse({ status: 201, description: "Contribution and proof created" })
  @ApiResponse({ status: 400, description: "Invalid fields or PDF proof" })
  @ApiResponse({ status: 403, description: "User is not an active member of the stokvel" })
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateMonthlyContributionDto,
    @UploadedFile() proof: Express.Multer.File
  ) {
    if (!proof) {
      throw new BadRequestException("A PDF proof file is required");
    }

    return this.monthlyContributionService.createForUser(user._id, dto, proof);
  }

  @Delete("proofs/:proofId")
  @ApiOperation({ summary: "Delete the authenticated user's unreviewed payment proof" })
  @ApiResponse({ status: 200, description: "Payment proof and stored file deleted" })
  deleteProof(@Param("proofId") proofId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.monthlyContributionService.deleteProof(user._id, proofId);
  }

  @Patch(":contributionId/review")
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @ApiOperation({ summary: "Approve or reject a member's payment proof" })
  @ApiBody({
    schema: {
      type: "object",
      required: ["decision"],
      properties: {
        decision: { type: "string", enum: ["approve", "reject"] },
        reason: { type: "string", maxLength: 500, description: "Required when rejecting" },
        approvalNote: { type: "string", maxLength: 500 }
      }
    }
  })
  @ApiResponse({ status: 200, description: "Payment proof reviewed" })
  @ApiResponse({ status: 403, description: "Only another active stokvel administrator may review this payment" })
  review(
    @Param("contributionId") contributionId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ReviewMonthlyContributionDto
  ) {
    return this.monthlyContributionService.reviewForStokvel(user._id, contributionId, dto);
  }
}
