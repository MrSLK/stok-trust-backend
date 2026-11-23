import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { DatabaseModule } from "../../libs/common/src/database/database.module";
import { MonthlyContribution, MonthlyContributionSchema } from "../../libs/common/src/database/schemas/monthly-contribution.schema";
import { PaymentProof, PaymentProofSchema } from "../../libs/common/src/database/schemas/payment-proof.schema";
import { Stokvel, StokvelSchema } from "../../libs/common/src/database/schemas/stokvel.schema";
import { StokvelMembership, StokvelMembershipSchema } from "../../libs/common/src/database/schemas/stokvel-membership.schema";
import { User, UserSchema } from "../../libs/common/src/database/schemas/user.schema";
import { CredScoreModule } from "../cred-score/cred-score.module";
import { MonthlyContributionService } from "./monthly-contribution.service";
import { MonthlyContributionController } from "./monthly-contribution.controller";
import { PaymentProofStorageService } from "./payment-proof-storage.service";

@Module({
  imports: [
    DatabaseModule,
    MongooseModule.forFeature([
      { name: MonthlyContribution.name, schema: MonthlyContributionSchema },
      { name: PaymentProof.name, schema: PaymentProofSchema },
      { name: Stokvel.name, schema: StokvelSchema },
      { name: StokvelMembership.name, schema: StokvelMembershipSchema },
      { name: User.name, schema: UserSchema }
    ]),
    CredScoreModule
  ],
  controllers: [MonthlyContributionController],
  providers: [MonthlyContributionService, PaymentProofStorageService]
})
export class MonthlyContributionModule {}
