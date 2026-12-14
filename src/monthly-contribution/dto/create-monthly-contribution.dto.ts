import { Type } from "class-transformer";
import { IsDateString, IsNumber, IsNotEmpty, IsString, Matches, Min } from "class-validator";

export class CreateMonthlyContributionDto {
  @IsString()
  @IsNotEmpty()
  stokvelId: string;

  @IsString()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  month: string;

  @IsDateString()
  @IsNotEmpty()
  datePaid: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount: number;
}
