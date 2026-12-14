import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import { getModelToken } from "@nestjs/mongoose";
import { Test, TestingModule } from "@nestjs/testing";
import { MonthlyContribution } from "../../libs/common/src/database/schemas/monthly-contribution.schema";
import { PaymentProof } from "../../libs/common/src/database/schemas/payment-proof.schema";
import { Stokvel } from "../../libs/common/src/database/schemas/stokvel.schema";
import { StokvelMembership } from "../../libs/common/src/database/schemas/stokvel-membership.schema";
import { User } from "../../libs/common/src/database/schemas/user.schema";
import { MonthlyContributionService } from "./monthly-contribution.service";
import { PaymentProofStorageService } from "./payment-proof-storage.service";
import { CredScoreService } from "../cred-score/cred-score.service";

describe("MonthlyContributionService", () => {
  let service: MonthlyContributionService;
  const contributionModel = { findById: jest.fn(), findOneAndUpdate: jest.fn(), findByIdAndUpdate: jest.fn() };
  const membershipModel = { findOne: jest.fn() };
  const paymentProofModel = {
    findById: jest.fn(),
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    findOneAndDelete: jest.fn(),
    create: jest.fn()
  };
  const paymentProofStorage = { uploadPdf: jest.fn(), deleteFile: jest.fn() };
  const credScoreService = {
    handleOnTimePayment: jest.fn(),
    handleLatePayment: jest.fn(),
    handleRejectedPayment: jest.fn()
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MonthlyContributionService,
        { provide: CredScoreService, useValue: credScoreService },
        { provide: getModelToken(MonthlyContribution.name), useValue: contributionModel },
        { provide: getModelToken(PaymentProof.name), useValue: paymentProofModel },
        { provide: getModelToken(Stokvel.name), useValue: {} },
        { provide: getModelToken(StokvelMembership.name), useValue: membershipModel },
        { provide: getModelToken(User.name), useValue: {} },
        { provide: PaymentProofStorageService, useValue: paymentProofStorage }
      ]
    }).compile();

    service = module.get<MonthlyContributionService>(MonthlyContributionService);
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  it("rejects a file that is not a PDF", async () => {
    const file = {
      buffer: Buffer.from("not a PDF"),
      size: 9,
      mimetype: "application/pdf"
    } as Express.Multer.File;

    await expect(
      service.createForUser("user-1", { stokvelId: "stokvel-1", month: "2026-11", amount: 500, datePaid: "2026-11-30" }, file)
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("requires a reason to reject a payment", async () => {
    await expect(service.reviewForStokvel("admin-1", "contribution-1", { decision: "reject" })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("prevents an admin from reviewing their own payment", async () => {
    contributionModel.findById.mockReturnValue({
      lean: () => ({
        exec: () => ({
          _id: "contribution-1",
          userId: "admin-1",
          stokvelId: "stokvel-1"
        })
      })
    });
    membershipModel.findOne.mockReturnValue({
      lean: () => ({
        exec: () => ({ role: "administrator", isActive: true })
      })
    });

    await expect(service.reviewForStokvel("admin-1", "contribution-1", { decision: "approve" })).rejects.toBeInstanceOf(ForbiddenException);
    expect(paymentProofModel.findOne).not.toHaveBeenCalled();
  });

  it("only lets stokvel administrators review payments", async () => {
    contributionModel.findById.mockReturnValue({
      lean: () => ({
        exec: () => ({
          _id: "contribution-1",
          userId: "member-1",
          stokvelId: "stokvel-1"
        })
      })
    });
    membershipModel.findOne.mockReturnValue({
      lean: () => ({
        exec: () => ({ role: "member", isActive: true })
      })
    });

    await expect(service.reviewForStokvel("member-2", "contribution-1", { decision: "approve" })).rejects.toBeInstanceOf(
      ForbiddenException
    );
    expect(paymentProofModel.findOne).not.toHaveBeenCalled();
  });

  it("uses the actual payment date for the on-time trust-score event", async () => {
    const contribution = {
      _id: "contribution-1",
      userId: "member-1",
      stokvelId: "stokvel-1",
      month: "2026-11"
    };
    const proof = {
      _id: "proof-1",
      status: "pending",
      datePaid: new Date("2026-11-30T00:00:00.000Z"),
      createdAt: new Date("2026-12-01T12:00:00.000Z")
    };
    contributionModel.findById.mockReturnValue({
      lean: () => ({ exec: () => Promise.resolve(contribution) })
    });
    membershipModel.findOne.mockReturnValue({
      lean: () => ({ exec: () => Promise.resolve({ role: "administrator", isActive: true }) })
    });
    paymentProofModel.findOne.mockReturnValue({
      sort: () => ({ exec: () => Promise.resolve(proof) })
    });
    paymentProofModel.findOneAndUpdate.mockResolvedValue(proof);
    contributionModel.findByIdAndUpdate.mockResolvedValue(contribution);
    credScoreService.handleOnTimePayment.mockResolvedValue(undefined);

    await service.reviewForStokvel("admin-1", "contribution-1", { decision: "approve" });

    expect(credScoreService.handleOnTimePayment).toHaveBeenCalledWith("member-1");
    expect(credScoreService.handleLatePayment).not.toHaveBeenCalled();
  });

  it("adds a late trust-score event when a proof is uploaded after its contribution month", async () => {
    const contribution = {
      _id: "contribution-1",
      userId: "member-1",
      stokvelId: "stokvel-1",
      month: "2026-11"
    };
    const proof = {
      _id: "proof-1",
      status: "pending",
      createdAt: new Date("2026-12-01T00:00:00.000Z")
    };
    contributionModel.findById.mockReturnValue({
      lean: () => ({ exec: () => Promise.resolve(contribution) })
    });
    membershipModel.findOne.mockReturnValue({
      lean: () => ({ exec: () => Promise.resolve({ role: "administrator", isActive: true }) })
    });
    paymentProofModel.findOne.mockReturnValue({
      sort: () => ({ exec: () => Promise.resolve(proof) })
    });
    paymentProofModel.findOneAndUpdate.mockResolvedValue(proof);
    contributionModel.findByIdAndUpdate.mockResolvedValue(contribution);
    credScoreService.handleLatePayment.mockResolvedValue(undefined);

    await service.reviewForStokvel("admin-1", "contribution-1", { decision: "approve" });

    expect(credScoreService.handleLatePayment).toHaveBeenCalledWith("member-1");
    expect(credScoreService.handleOnTimePayment).not.toHaveBeenCalled();
  });

  it("tracks a rejected proof without changing the contribution status", async () => {
    const contribution = {
      _id: "contribution-1",
      userId: "member-1",
      stokvelId: "stokvel-1",
      month: "2026-11"
    };
    const proof = {
      _id: "proof-1",
      status: "pending",
      createdAt: new Date("2026-11-15T12:00:00.000Z")
    };
    contributionModel.findById.mockReturnValue({
      lean: () => ({ exec: () => Promise.resolve(contribution) })
    });
    membershipModel.findOne.mockReturnValue({
      lean: () => ({ exec: () => Promise.resolve({ role: "administrator", isActive: true }) })
    });
    paymentProofModel.findOne.mockReturnValue({
      sort: () => ({ exec: () => Promise.resolve(proof) })
    });
    paymentProofModel.findOneAndUpdate.mockResolvedValue(proof);
    credScoreService.handleRejectedPayment.mockResolvedValue(undefined);

    await service.reviewForStokvel("admin-1", "contribution-1", {
      decision: "reject",
      reason: "Unreadable proof"
    });

    expect(credScoreService.handleRejectedPayment).toHaveBeenCalledWith("member-1");
    expect(contributionModel.findByIdAndUpdate).not.toHaveBeenCalled();
  });

  it("deletes an unreviewed proof from the database and Cloudinary for its uploader", async () => {
    const proof = {
      _id: "proof-1",
      uploadedBy: "member-1",
      status: "pending",
      publicId: "payment-proofs/proof-1.pdf",
      toObject: () => ({ _id: "proof-1" })
    };
    paymentProofModel.findById.mockReturnValue({ exec: () => Promise.resolve(proof) });
    paymentProofModel.findOneAndDelete.mockReturnValue({ exec: () => Promise.resolve(proof) });
    paymentProofStorage.deleteFile.mockResolvedValue(undefined);

    await expect(service.deleteProof("member-1", "proof-1")).resolves.toEqual({
      success: true,
      proofId: "proof-1"
    });

    expect(paymentProofModel.findOneAndDelete).toHaveBeenCalledWith({
      _id: "proof-1",
      uploadedBy: "member-1",
      status: "pending"
    });
    expect(paymentProofStorage.deleteFile).toHaveBeenCalledWith("payment-proofs/proof-1.pdf");
  });

  it("only lets the proof uploader delete it", async () => {
    paymentProofModel.findById.mockReturnValue({
      exec: () =>
        Promise.resolve({
          uploadedBy: "member-1",
          status: "pending",
          publicId: "payment-proofs/proof-1.pdf"
        })
    });

    await expect(service.deleteProof("member-2", "proof-1")).rejects.toBeInstanceOf(ForbiddenException);
    expect(paymentProofModel.findOneAndDelete).not.toHaveBeenCalled();
    expect(paymentProofStorage.deleteFile).not.toHaveBeenCalled();
  });

  it("does not delete reviewed proofs", async () => {
    paymentProofModel.findById.mockReturnValue({
      exec: () =>
        Promise.resolve({
          uploadedBy: "member-1",
          status: "paid",
          publicId: "payment-proofs/proof-1.pdf"
        })
    });

    await expect(service.deleteProof("member-1", "proof-1")).rejects.toBeInstanceOf(ConflictException);
    expect(paymentProofModel.findOneAndDelete).not.toHaveBeenCalled();
    expect(paymentProofStorage.deleteFile).not.toHaveBeenCalled();
  });
});
