import { ApiProperty } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsBoolean, IsIn, IsInt, IsOptional, Min } from "class-validator";
import { StokvelInviteStatus } from "../../../libs/common/src/enums/stokvel-invite.enum";

export class UpdateStokvelInviteDto {
  @ApiProperty({
    enum: [StokvelInviteStatus.ACCEPTED, StokvelInviteStatus.DECLINED],
    enumName: "StokvelInviteStatus",
    example: StokvelInviteStatus.ACCEPTED
  })
  @IsIn([StokvelInviteStatus.ACCEPTED, StokvelInviteStatus.DECLINED])
  newInviteStatus: StokvelInviteStatus.ACCEPTED | StokvelInviteStatus.DECLINED;

  @ApiProperty({ required: false, example: true })
  @IsOptional()
  @IsBoolean()
  termsAccepted?: boolean;

  @ApiProperty({ required: false, example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  constitutionVersion?: number;
}
