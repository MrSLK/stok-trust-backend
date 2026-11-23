import { Transform } from "class-transformer";
import { IsIn, IsOptional, IsString, MaxLength, MinLength, ValidateIf } from "class-validator";

export class ReviewMonthlyContributionDto {
  @IsIn(["approve", "reject"])
  decision: "approve" | "reject";

  @ValidateIf(dto => dto.decision === "reject")
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  reason?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  approvalNote?: string;
}
