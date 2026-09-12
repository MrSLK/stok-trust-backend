import { ApiProperty } from "@nestjs/swagger";
import { IsEnum } from "class-validator";
import { StokvelInviteStatus } from "../../../libs/common/src/enums/stokvel-invite.enum";

export class UpdateStokvelInviteDto {
  @ApiProperty({
    enum: StokvelInviteStatus,
    enumName: "StokvelInviteStatus",
    example: StokvelInviteStatus.ACCEPTED
  })
  @IsEnum(StokvelInviteStatus)
  newInviteStatus: StokvelInviteStatus;
}
