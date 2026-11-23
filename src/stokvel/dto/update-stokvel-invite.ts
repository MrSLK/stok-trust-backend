import { ApiProperty } from "@nestjs/swagger";
import { IsIn } from "class-validator";
import { StokvelInviteStatus } from "../../../libs/common/src/enums/stokvel-invite.enum";

export class UpdateStokvelInviteDto {
  @ApiProperty({
    enum: [StokvelInviteStatus.ACCEPTED, StokvelInviteStatus.DECLINED],
    enumName: "StokvelInviteStatus",
    example: StokvelInviteStatus.ACCEPTED
  })
  @IsIn([StokvelInviteStatus.ACCEPTED, StokvelInviteStatus.DECLINED])
  newInviteStatus: StokvelInviteStatus.ACCEPTED | StokvelInviteStatus.DECLINED;
}
