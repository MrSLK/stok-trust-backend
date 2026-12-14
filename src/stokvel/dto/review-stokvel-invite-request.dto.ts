import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn, IsString, Matches, MaxLength, ValidateIf } from "class-validator";

export class ReviewStokvelInviteRequestDto {
  @ApiProperty({ enum: ["approve", "reject", "recall"] })
  @IsIn(["approve", "reject", "recall"])
  decision: "approve" | "reject" | "recall";

  @ApiPropertyOptional({ maxLength: 500 })
  @ValidateIf(dto => dto.decision === "reject")
  @IsString()
  @Matches(/\S/, { message: "A rejection reason is required" })
  @MaxLength(500)
  reason?: string;
}
