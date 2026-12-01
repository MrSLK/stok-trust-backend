import { Transform } from "class-transformer";
import { ApiProperty } from "@nestjs/swagger";
import { IsIn, IsString, MaxLength, MinLength } from "class-validator";

export const STOKVEL_BANK_BRANCH_CODES: Record<string, string> = {
  "Absa Bank": "632005",
  "African Bank": "430000",
  "Bank Zero": "888000",
  "Bidvest Bank": "462005",
  "Capitec Bank (Personal)": "470010",
  "Capitec Business": "450105",
  "Discovery Bank": "679000",
  "FNB (First National Bank)": "250655",
  "GoTyme Bank (formerly TymeBank)": "678910",
  "Investec Bank": "580105",
  Nedbank: "198765",
  "Old Mutual": "462005",
  Postbank: "460005",
  "RMB Private Bank": "222026",
  "Standard Bank": "051001"
};

export const STOKVEL_BANK_ACCOUNT_TYPES = [
  "Current / Cheque Account",
  "Entry-Level / Pay-As-You-Transact Account",
  "Student / Youth Account",
  "Senior / Pensioner Account",
  "Private / Wealth Banking Account",
  "Instant Access Savings Account",
  "Notice Deposit Account (e.g., 7-day, 32-day)",
  "Fixed Deposit Account",
  "Money Market Account",
  "Tax-Free Savings Account (TFSA)",
  "Stokvel / Group Savings Account",
  "Credit Card Account",
  "Overdraft Facility",
  "Revolving Credit / Personal Loan Account",
  "Sole Proprietor / Freelancer Account",
  "Business Current Account (Pty Ltd / CC)",
  "Trust / Estate Account",
  "Non-Resident Account",
  "Foreign Currency Account (e.g., USD, EUR, GBP)"
] as const;

export class SubmitStokvelBankingDetailsDto {
  @ApiProperty({ enum: Object.keys(STOKVEL_BANK_BRANCH_CODES), example: "FNB (First National Bank)" })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @IsIn(Object.keys(STOKVEL_BANK_BRANCH_CODES))
  bankName: string;

  @ApiProperty({ example: "1234567890" })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(4)
  @MaxLength(34)
  accountNumber: string;

  @ApiProperty({ enum: STOKVEL_BANK_ACCOUNT_TYPES })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @IsIn(STOKVEL_BANK_ACCOUNT_TYPES)
  accountType: string;
}
