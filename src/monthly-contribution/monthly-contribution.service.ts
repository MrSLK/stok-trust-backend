import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  InternalServerErrorException,
  Injectable,
  Logger,
  NotFoundException
} from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { MonthlyContribution, MonthlyContributionDocument } from "../../libs/common/src/database/schemas/monthly-contribution.schema";
import { PaymentProof, PaymentProofDocument } from "../../libs/common/src/database/schemas/payment-proof.schema";
import { Stokvel, StokvelDocument } from "../../libs/common/src/database/schemas/stokvel.schema";
import { StokvelMembership, StokvelMembershipDocument } from "../../libs/common/src/database/schemas/stokvel-membership.schema";
import { User, UserDocument } from "../../libs/common/src/database/schemas/user.schema";
import { ContributionStatus } from "../../libs/common/src/enums/monthly-contribution.enum";
import { PaymentStatus } from "../../libs/common/src/enums/payment-status.enum";
import { MemberRole } from "../../libs/common/src/enums/member-role.enum";
import { PaymentProofStorageService } from "./payment-proof-storage.service";
import { CreateMonthlyContributionDto } from "./dto/create-monthly-contribution.dto";
import { ReviewMonthlyContributionDto } from "./dto/review-monthly-contribution.dto";
import { CredScoreService } from "../cred-score/cred-score.service";
import moment from "moment-timezone";

const MAX_PROOF_SIZE = 10 * 1024 * 1024;
const PDF_SIGNATURE = Buffer.from("%PDF-", "ascii");

@Injectable()
export class MonthlyContributionService {
  private readonly logger = new Logger(MonthlyContributionService.name);

  constructor(
    @InjectModel(MonthlyContribution.name)
    private readonly contributionModel: Model<MonthlyContributionDocument>,
    @InjectModel(PaymentProof.name)
    private readonly paymentProofModel: Model<PaymentProofDocument>,
    @InjectModel(Stokvel.name)
    private readonly stokvelModel: Model<StokvelDocument>,
    @InjectModel(StokvelMembership.name)
    private readonly membershipModel: Model<StokvelMembershipDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    private readonly paymentProofStorage: PaymentProofStorageService,
    private readonly credScoreService: CredScoreService
  ) {}

  async getForUser(userId: string) {
    const contributions = await this.contributionModel.find({ userId }).sort({ createdAt: -1 }).lean().exec();
    if (contributions.length === 0) return { data: [] };

    const contributionIds = contributions.map(contribution => contribution._id);
    const stokvelIds = [...new Set(contributions.map(contribution => contribution.stokvelId))];
    const [stokvels, proofs] = await Promise.all([
      this.stokvelModel
        .find({ _id: { $in: stokvelIds } })
        .select("_id name")
        .lean()
        .exec(),
      this.paymentProofModel
        .find({ MonthlyContributionId: { $in: contributionIds } })
        .sort({ createdAt: -1 })
        .lean()
        .exec()
    ]);

    const stokvelById = new Map(stokvels.map(stokvel => [stokvel._id, stokvel]));
    const proofByContributionId = new Map<string, (typeof proofs)[number]>();
    for (const proof of proofs) {
      if (!proofByContributionId.has(proof.MonthlyContributionId)) {
        proofByContributionId.set(proof.MonthlyContributionId, proof);
      }
    }

    return {
      data: contributions.map(contribution => {
        const stokvel = stokvelById.get(contribution.stokvelId);
        const proof = proofByContributionId.get(contribution._id);
        return {
          ...contribution,
          stokvel: stokvel ? { _id: stokvel._id, name: stokvel.name } : null,
          paymentProof: proof
            ? {
                _id: proof._id,
                status: proof.status,
                fileUrl: proof.fileUrl,
                fileName: proof.fileName ?? "Payment proof.pdf",
                datePaid: proof.datePaid,
                note: proof.note,
                reviewedBy: proof.reviewedBy,
                reviewedAt: proof.reviewedAt,
                createdAt: proof.createdAt
              }
            : null
        };
      })
    };
  }

  async getForStokvel(stokvelId: string, userId: string) {
    const membership = await this.membershipModel.findOne({ userId, stokvelId, isActive: true }).lean().exec();
    if (!membership) throw new ForbiddenException("You must be an active member of this stokvel");

    const stokvel = await this.stokvelModel.findById(stokvelId).select("_id name").lean().exec();
    if (!stokvel) throw new NotFoundException("Stokvel not found");

    const contributions = await this.contributionModel.find({ stokvelId }).sort({ createdAt: -1 }).lean().exec();
    if (contributions.length === 0) {
      return { stokvel, canReview: membership.role === MemberRole.ADMINISTRATOR, data: [] };
    }

    const contributionIds = contributions.map(contribution => contribution._id);
    const proofs = await this.paymentProofModel
      .find({ MonthlyContributionId: { $in: contributionIds } })
      .sort({ createdAt: -1 })
      .lean()
      .exec();

    const userIds = new Set(contributions.map(contribution => contribution.userId));
    for (const proof of proofs) {
      userIds.add(proof.uploadedBy);
      if (proof.reviewedBy) userIds.add(proof.reviewedBy);
    }
    const users = await this.userModel
      .find({ _id: { $in: [...userIds] } })
      .select("_id profile.firstName profile.lastName profile.email")
      .lean()
      .exec();
    const userById = new Map(users.map(user => [user._id, user]));
    const proofsByContributionId = new Map<string, typeof proofs>();
    for (const proof of proofs) {
      const list = proofsByContributionId.get(proof.MonthlyContributionId) ?? [];
      list.push(proof);
      proofsByContributionId.set(proof.MonthlyContributionId, list);
    }

    return {
      stokvel,
      canReview: membership.role === MemberRole.ADMINISTRATOR,
      data: contributions.map(contribution => {
        const member = userById.get(contribution.userId);
        const contributionProofs = proofsByContributionId.get(contribution._id) ?? [];
        const latestProof = contributionProofs[0];
        const reviewer = latestProof?.reviewedBy ? userById.get(latestProof.reviewedBy) : undefined;
        return {
          ...contribution,
          stokvel: { _id: stokvel._id, name: stokvel.name },
          member: {
            userId: contribution.userId,
            firstName: member?.profile?.firstName ?? "Unknown",
            lastName: member?.profile?.lastName ?? "member",
            email: member?.profile?.email
          },
          paymentProof: latestProof
            ? {
                _id: latestProof._id,
                status: latestProof.status,
                fileUrl: latestProof.fileUrl,
                fileName: latestProof.fileName ?? "Payment proof.pdf",
                datePaid: latestProof.datePaid,
                note: latestProof.note,
                reviewedAt: latestProof.reviewedAt,
                reviewedBy: latestProof.reviewedBy,
                reviewedByName: reviewer ? `${reviewer.profile?.firstName ?? ""} ${reviewer.profile?.lastName ?? ""}`.trim() : undefined,
                createdAt: latestProof.createdAt
              }
            : null,
          receipts: contributionProofs.map(proof => ({
            _id: proof._id,
            fileName: proof.fileName ?? "Payment proof.pdf",
            url: proof.fileUrl,
            uploadedAt: proof.createdAt,
            datePaid: proof.datePaid,
            status: proof.status,
            uploadedByUserId: proof.uploadedBy,
            note: proof.note,
            reviewedAt: proof.reviewedAt,
            reviewedByName: (() => {
              const reviewer = proof.reviewedBy ? userById.get(proof.reviewedBy) : undefined;
              return reviewer ? `${reviewer.profile?.firstName ?? ""} ${reviewer.profile?.lastName ?? ""}`.trim() : undefined;
            })(),
            uploadedByName: (() => {
              const uploader = userById.get(proof.uploadedBy);
              return uploader ? `${uploader.profile?.firstName ?? ""} ${uploader.profile?.lastName ?? ""}`.trim() : undefined;
            })()
          }))
        };
      })
    };
  }

  async createForUser(userId: string, dto: CreateMonthlyContributionDto, proofFile: Express.Multer.File) {
    this.validatePdf(proofFile);

    const stokvel = await this.stokvelModel.findById(dto.stokvelId).lean().exec();
    if (!stokvel || !stokvel.isActive) throw new NotFoundException("Active stokvel not found");
    if (dto.amount !== stokvel.monthlyContribution) {
      throw new BadRequestException("Contribution amount must match the stokvel's monthly contribution");
    }

    const membership = await this.membershipModel.findOne({ userId, stokvelId: dto.stokvelId, isActive: true }).lean().exec();
    if (!membership) throw new ForbiddenException("You must be an active member of this stokvel");

    const existingContribution = await this.contributionModel.findOne({ userId, stokvelId: dto.stokvelId, month: dto.month }).exec();
    let contribution: MonthlyContributionDocument;
    let createdContribution = false;
    if (existingContribution) {
      const latestProof = await this.paymentProofModel
        .findOne({ MonthlyContributionId: existingContribution._id })
        .sort({ createdAt: -1 })
        .lean()
        .exec();
      if (existingContribution.status === ContributionStatus.PAID || (latestProof && latestProof.status !== PaymentStatus.REJECTED)) {
        throw new ConflictException("A contribution for this stokvel and month already exists");
      }
      contribution = existingContribution;
    } else {
      contribution = await this.contributionModel.create({
        userId,
        stokvelId: dto.stokvelId,
        month: dto.month,
        amount: dto.amount,
        status: ContributionStatus.PENDING
      });
      createdContribution = true;
    }

    let uploadedFile: { fileUrl: string; publicId: string };
    try {
      uploadedFile = await this.paymentProofStorage.uploadPdf(proofFile, contribution._id);
    } catch (error) {
      if (createdContribution) await this.removeContribution(contribution._id);
      throw error;
    }

    let paymentProof: PaymentProofDocument;
    try {
      paymentProof = await this.paymentProofModel.create({
        MonthlyContributionId: contribution._id,
        uploadedBy: userId,
        fileUrl: uploadedFile.fileUrl,
        publicId: uploadedFile.publicId,
        datePaid: new Date(dto.datePaid),
        fileName: proofFile.originalname
      });
    } catch (error) {
      if (createdContribution) await this.removeContribution(contribution._id);
      await this.removeUploadedFile(uploadedFile.publicId);
      throw error;
    }

    return {
      ...contribution.toObject(),
      stokvel: { _id: stokvel._id, name: stokvel.name },
      paymentProof: {
        _id: paymentProof._id,
        status: paymentProof.status,
        fileUrl: paymentProof.fileUrl,
        fileName: paymentProof.fileName,
        datePaid: paymentProof.datePaid,
        createdAt: paymentProof.createdAt
      }
    };
  }

  async deleteProof(userId: string, proofId: string) {
    const proof = await this.paymentProofModel.findById(proofId).exec();
    if (!proof) throw new NotFoundException("Payment proof not found");
    if (proof.uploadedBy !== userId) {
      throw new ForbiddenException("Only the uploader can delete this payment proof");
    }
    if (proof.status !== PaymentStatus.PENDING && proof.status !== PaymentStatus.REJECTED) {
      throw new ConflictException("Reviewed payment proofs cannot be deleted");
    }

    const publicId = proof.publicId ?? this.getPublicIdFromUrl(proof.fileUrl);
    const deletedProof = await this.paymentProofModel
      .findOneAndDelete({
        _id: proofId,
        uploadedBy: userId,
        status: proof.status
      })
      .exec();
    if (!deletedProof) throw new ConflictException("This payment proof has already been reviewed or deleted");

    try {
      await this.paymentProofStorage.deleteFile(publicId);
    } catch (error) {
      try {
        await this.paymentProofModel.create(deletedProof.toObject());
      } catch (restoreError) {
        this.logger.error(
          `Could not restore payment proof ${proofId} after storage deletion failed`,
          restoreError instanceof Error ? restoreError.stack : undefined
        );
        throw new InternalServerErrorException("Payment proof deletion failed and its record could not be restored");
      }
      throw error;
    }

    return { success: true, proofId };
  }

  async reviewForStokvel(userId: string, contributionId: string, dto: ReviewMonthlyContributionDto) {
    if (dto.decision === "reject" && !dto.reason?.trim()) {
      throw new BadRequestException("A reason is required to reject a payment");
    }

    const contribution = await this.contributionModel.findById(contributionId).lean().exec();
    if (!contribution) throw new NotFoundException("Monthly contribution not found");

    const membership = await this.membershipModel.findOne({ userId, stokvelId: contribution.stokvelId, isActive: true }).lean().exec();
    if (!membership || membership.role !== MemberRole.ADMINISTRATOR) {
      throw new ForbiddenException("Only an active stokvel administrator can review payments");
    }
    if (contribution.userId === userId) {
      throw new ForbiddenException("You cannot review your own payment");
    }

    const latestProof = await this.paymentProofModel.findOne({ MonthlyContributionId: contributionId }).sort({ createdAt: -1 }).exec();
    if (!latestProof) throw new NotFoundException("Payment proof not found");
    if (latestProof.status !== PaymentStatus.PENDING) {
      throw new ConflictException("This payment has already been reviewed");
    }

    const reviewedAt = new Date();
    const decisionStatus = dto.decision === "approve" ? PaymentStatus.PAID : PaymentStatus.REJECTED;
    const reason = dto.decision === "reject" ? dto.reason.trim() : dto.approvalNote?.trim() || null;
    const reviewedProof = await this.paymentProofModel.findOneAndUpdate(
      { _id: latestProof._id, status: PaymentStatus.PENDING },
      {
        $set: {
          status: decisionStatus,
          note: reason,
          reviewedBy: userId,
          reviewedAt
        }
      },
      { new: true, runValidators: true }
    );
    if (!reviewedProof) throw new ConflictException("This payment has already been reviewed");

    if (dto.decision === "approve") {
      let contributionMarkedPaid = false;
      try {
        const updatedContribution = await this.contributionModel.findByIdAndUpdate(
          contributionId,
          { $set: { status: ContributionStatus.PAID, paidAt: reviewedAt } },
          { new: true, runValidators: true }
        );
        if (!updatedContribution) throw new NotFoundException("Monthly contribution not found");
        contributionMarkedPaid = true;
        if (this.isOnTimePayment(contribution.month, latestProof.datePaid ?? latestProof.createdAt)) {
          await this.credScoreService.handleOnTimePayment(contribution.userId);
        } else {
          await this.credScoreService.handleLatePayment(contribution.userId);
        }
      } catch (error) {
        await this.restorePendingProof(reviewedProof._id);
        if (contributionMarkedPaid) {
          await this.restorePendingContribution(contributionId, reviewedAt);
        }
        throw error;
      }
    } else {
      try {
        await this.credScoreService.handleRejectedPayment(contribution.userId);
      } catch (error) {
        await this.restorePendingProof(reviewedProof._id);
        throw error;
      }
    }

    return {
      contributionId,
      decision: dto.decision,
      paymentProof: {
        _id: reviewedProof._id,
        status: reviewedProof.status,
        note: reviewedProof.note,
        reviewedBy: reviewedProof.reviewedBy,
        reviewedAt: reviewedProof.reviewedAt
      }
    };
  }

  private validatePdf(file: Express.Multer.File): void {
    if (!file || !Buffer.isBuffer(file.buffer) || file.size === 0) {
      throw new BadRequestException("A PDF proof file is required");
    }
    if (file.size > MAX_PROOF_SIZE) {
      throw new BadRequestException("The PDF proof must be 10 MB or smaller");
    }
    if (file.mimetype !== "application/pdf" || !file.buffer.subarray(0, PDF_SIGNATURE.length).equals(PDF_SIGNATURE)) {
      throw new BadRequestException("The uploaded proof must be a valid PDF");
    }
  }

  private isOnTimePayment(month: string, uploadedAt: Date): boolean {
    const monthEnd = moment.tz(month, "YYYY-MM", "Africa/Johannesburg").endOf("month");
    return monthEnd.isValid() && moment(uploadedAt).isSameOrBefore(monthEnd);
  }

  private getPublicIdFromUrl(fileUrl: string): string {
    try {
      const path = new URL(fileUrl).pathname;
      const uploadPath = path.split("/raw/upload/")[1];
      if (!uploadPath) throw new Error("Cloudinary raw upload path is missing");
      const publicId = uploadPath.replace(/^v\d+\//, "");
      if (!publicId) throw new Error("Cloudinary public ID is missing");
      return decodeURIComponent(publicId);
    } catch (error) {
      this.logger.error(
        "Could not derive the Cloudinary public ID for a legacy payment proof",
        error instanceof Error ? error.message : undefined
      );
      throw new BadRequestException("This payment proof cannot be removed from storage");
    }
  }

  private async restorePendingContribution(contributionId: string, paidAt: Date): Promise<void> {
    try {
      const result = await this.contributionModel
        .updateOne(
          { _id: contributionId, status: ContributionStatus.PAID, paidAt },
          { $set: { status: ContributionStatus.PENDING }, $unset: { paidAt: 1 } }
        )
        .exec();
      if (!result.modifiedCount) throw new Error(`Contribution ${contributionId} was not restored`);
    } catch (error) {
      this.logger.error(`Could not restore contribution ${contributionId}`, error instanceof Error ? error.stack : undefined);
      throw new InternalServerErrorException("Payment review could not be completed");
    }
  }

  private async removeContribution(contributionId: string): Promise<void> {
    try {
      await this.contributionModel.deleteOne({ _id: contributionId }).exec();
    } catch (error) {
      this.logger.error(`Could not roll back contribution ${contributionId}`, error instanceof Error ? error.stack : undefined);
    }
  }

  private async removeUploadedFile(publicId: string): Promise<void> {
    try {
      await this.paymentProofStorage.deleteFile(publicId);
    } catch (error) {
      this.logger.error(`Could not remove uploaded proof ${publicId}`, error instanceof Error ? error.stack : undefined);
    }
  }

  private async restorePendingProof(proofId: string): Promise<void> {
    try {
      await this.paymentProofModel
        .findByIdAndUpdate(proofId, {
          $set: {
            status: PaymentStatus.PENDING,
            note: null,
            reviewedBy: null,
            reviewedAt: null
          }
        })
        .exec();
    } catch (error) {
      this.logger.error(`Could not restore payment proof ${proofId}`, error instanceof Error ? error.stack : undefined);
      throw new InternalServerErrorException("Payment review could not be completed");
    }
  }
}
