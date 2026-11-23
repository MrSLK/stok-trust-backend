import { ApiProperty } from "@nestjs/swagger";
import { IsEmail, IsEnum, IsNotEmpty, IsOptional, IsString, Matches } from "class-validator";
import { MemberRole } from "../../../libs/common/src/enums/member-role.enum";

export class CreateStokvelInviteDto {
  @ApiProperty({ example: "Thabo" })
  @IsString()
  @IsNotEmpty()
  firstName: string;

  @ApiProperty({ example: "Mokoena" })
  @IsString()
  @IsNotEmpty()
  lastName: string;

  @ApiProperty({ example: "thabo@example.com" })
  @IsEmail()
  email: string;

  @ApiProperty({ example: "+27821234567" })
  @IsString()
  @IsNotEmpty()
  @Matches(/^[+]?[\d\s()-]{7,17}$/, {
    message: "cellNumber must be a valid phone number"
  })
  cellNumber: string;

  @ApiProperty({ enum: MemberRole, required: false, default: MemberRole.MEMBER })
  @IsOptional()
  @IsEnum(MemberRole)
  role?: MemberRole;
}
