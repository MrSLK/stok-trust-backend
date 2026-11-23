import { ApiProperty } from "@nestjs/swagger";
import { IsNotEmpty, IsString } from "class-validator";

export class MakeStokvelAdminDto {
  @ApiProperty({ example: "user_123" })
  @IsString()
  @IsNotEmpty()
  userId: string;
}
