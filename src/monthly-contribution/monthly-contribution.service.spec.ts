import { BadRequestException, ForbiddenException } from "@nestjs/common";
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
  const paymentProofModel = { findOne: jest.fn(), findOneAndUpdate: jest.fn() };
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
        { provide: PaymentProofStorageService, useValue: {} }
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

    await expect(service.createForUser("user-1", { stokvelId: "stokvel-1", month: "2026-11", amount: 500 }, file)).rejects.toBeInstanceOf(
      BadRequestException
    );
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

  it("adds an on-time trust-score event when a payment uploaded by month-end is approved", async () => {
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
});
