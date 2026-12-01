import { StringManipulation } from "./../../utils/string-manipulation";
import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { HydratedDocument } from "mongoose";
import { User } from "./user.schema";

const stringUtils = new StringManipulation();

export type StokvelDocument = HydratedDocument<Stokvel> & {
  _id: string;
};

@Schema({ _id: false })
class BankingDetails {
  @Prop({ type: String, required: true })
  bankName: string;

  @Prop({ type: String, required: true })
  accountHolderName: string;

  @Prop({ type: String, required: true })
  accountNumber: string;

  @Prop({ type: String, required: true })
  branchCode: string;

  @Prop({ type: String, required: true })
  accountType: string;
}

const BankingDetailsSchema = SchemaFactory.createForClass(BankingDetails);

@Schema({ _id: false })
class PendingBankingDetails {
  @Prop({ type: String, required: true })
  proposalId: string;

  @Prop({ type: String, enum: ["pending"], default: "pending", required: true })
  status: "pending";

  @Prop({ type: BankingDetailsSchema, required: true })
  details: BankingDetails;

  @Prop({ type: String, required: true, ref: User.name })
  proposedBy: string;

  @Prop({ type: Date, required: true })
  proposedAt: Date;

  @Prop({ type: [String], default: [] })
  approvals: string[];
}

const PendingBankingDetailsSchema = SchemaFactory.createForClass(PendingBankingDetails);

@Schema({ collection: "stokvels", timestamps: true })
export class Stokvel {
  @Prop({ default: () => stringUtils.generateCustomID() })
  _id: string;

  @Prop({ type: String, required: true })
  name: string;

  @Prop({ type: String, required: true })
  description: string;

  @Prop({ type: String, required: true })
  location: string;

  @Prop({ type: String, required: true })
  type: string;

  @Prop({ type: Number, required: true })
  monthlyContribution: number;

  @Prop({ type: String, default: null })
  nasasaRegistrationNumber?: string;

  @Prop({
    required: true,
    type: [{ type: String, ref: User.name }],
    validate: [(val: string[]) => val.length <= 3, "Max 3 admins allowed"]
  })
  adminIds: string[];

  @Prop({ type: String, ref: User.name, required: true })
  createdBy: string;

  @Prop({ default: true })
  isActive: boolean;

  @Prop({ type: Boolean, default: false })
  isComplete: boolean;

  @Prop({ type: BankingDetailsSchema, default: null, select: false })
  bankingDetails: BankingDetails | null;

  @Prop({ type: PendingBankingDetailsSchema, default: null, select: false })
  pendingBankingDetails: PendingBankingDetails | null;

  @Prop({ type: Date, default: new Date() })
  createdAt: Date;

  @Prop({ type: Date, default: new Date() })
  updatedAt: Date;
}

// Generate Mongoose schema from NestJS schema
export const StokvelSchema = SchemaFactory.createForClass(Stokvel);
