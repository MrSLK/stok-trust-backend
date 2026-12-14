import { getModelToken } from "@nestjs/mongoose";
import { Test, TestingModule } from "@nestjs/testing";
import { ConfigService } from "@nestjs/config";
import { MonthlyContribution } from "../../libs/common/src/database/schemas/monthly-contribution.schema";
import { StokvelInvite } from "../../libs/common/src/database/schemas/stokvel-invite.schema";
import { StokvelMembership } from "../../libs/common/src/database/schemas/stokvel-membership.schema";
import { StokvelPolicy } from "../../libs/common/src/database/schemas/stokvel-policy.schema";
import { Stokvel } from "../../libs/common/src/database/schemas/stokvel.schema";
import { User } from "../../libs/common/src/database/schemas/user.schema";
import { CredScore } from "../../libs/common/src/database/schemas/cred-score.schema";
import { MemberRole } from "../../libs/common/src/enums/member-role.enum";
import { StokvelInviteStatus } from "../../libs/common/src/enums/stokvel-invite.enum";
import { CommunicationService } from "../../libs/common/src/utils/send-communication";
import { StokvelMembershipService } from "../stokvel-membership/stokvel-membership.service";
import { StokvelRepository } from "./stokvel.repository";
import { StokvelService } from "./stokvel.service";

const queryResult = <T>(value: T) => ({
  lean: () => ({ exec: () => Promise.resolve(value) })
});

describe("StokvelService invite approvals", () => {
  let service: StokvelService;

  const stokvel = { _id: "stokvel-1", name: "Community Savers", adminIds: [] };
  const stokvelRepository = { findById: jest.fn() };
  const membershipModel = { findOne: jest.fn() };
  const inviteModel = {
    findOne: jest.fn(),
    find: jest.fn(),
    countDocuments: jest.fn(),
    create: jest.fn(),
    findOneAndUpdate: jest.fn()
  };
  const userModel = { findById: jest.fn(), find: jest.fn() };
  const credScoreModel = { find: jest.fn(), findOne: jest.fn() };
  const stokvelModel = { find: jest.fn() };
  const configService = { get: jest.fn() };
  const communicationService = { sendEmail: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    stokvelRepository.findById.mockResolvedValue(stokvel);
    membershipModel.findOne.mockReturnValue(queryResult({ role: MemberRole.MEMBER }));
    inviteModel.findOne.mockResolvedValue(null);
    inviteModel.countDocuments.mockResolvedValue(0);
    configService.get.mockReturnValue({ frontendBaseUrl: "https://example.test" });
    communicationService.sendEmail.mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StokvelService,
        { provide: StokvelRepository, useValue: stokvelRepository },
        { provide: StokvelMembershipService, useValue: {} },
        { provide: ConfigService, useValue: configService },
        { provide: CommunicationService, useValue: communicationService },
        { provide: getModelToken(StokvelPolicy.name), useValue: {} },
        { provide: getModelToken(StokvelMembership.name), useValue: membershipModel },
        { provide: getModelToken(MonthlyContribution.name), useValue: {} },
        { provide: getModelToken(StokvelInvite.name), useValue: inviteModel },
        { provide: getModelToken(User.name), useValue: userModel },
        { provide: getModelToken(CredScore.name), useValue: credScoreModel },
        { provide: getModelToken(Stokvel.name), useValue: stokvelModel }
      ]
    }).compile();

    service = module.get<StokvelService>(StokvelService);
  });

  it("holds a member invite request without exposing a code or sending email", async () => {
    membershipModel.findOne.mockReturnValue(queryResult({ role: MemberRole.MEMBER }));
    inviteModel.create.mockImplementation((values: Record<string, unknown>) =>
      Promise.resolve({
        _id: "invite-1",
        ...values
      })
    );

    const result = await service.createInvite(
      "stokvel-1",
      {
        firstName: "Thabo",
        lastName: "Mokoena",
        email: "  THABO@example.com ",
        cellNumber: "+27821234567"
      },
      "member-1"
    );

    expect(result).toMatchObject({
      email: "thabo@example.com",
      inviteStatus: StokvelInviteStatus.PENDING_APPROVAL,
      requiresApproval: true
    });
    expect(result).not.toHaveProperty("inviteCode");
    expect(communicationService.sendEmail).not.toHaveBeenCalled();
  });

  it("sends an administrator-created invite immediately", async () => {
    membershipModel.findOne.mockReturnValue(queryResult({ role: MemberRole.ADMINISTRATOR }));
    const inviteDocument = {
      _id: "invite-2",
      inviteCode: "ABCD1234",
      firstName: "Thabo",
      lastName: "Mokoena",
      email: "thabo@example.com",
      cellNumber: "+27821234567",
      stokvelId: "stokvel-1",
      role: MemberRole.MEMBER,
      inviteStatus: StokvelInviteStatus.PENDING,
      toObject: () => ({
        _id: "invite-2",
        inviteCode: "ABCD1234",
        email: "thabo@example.com",
        inviteStatus: StokvelInviteStatus.PENDING
      })
    };
    inviteModel.create.mockResolvedValue(inviteDocument);

    const result = await service.createInvite(
      "stokvel-1",
      {
        firstName: "Thabo",
        lastName: "Mokoena",
        email: "thabo@example.com",
        cellNumber: "+27821234567"
      },
      "admin-1"
    );

    expect(result).toMatchObject({
      inviteCode: "ABCD1234",
      inviteStatus: StokvelInviteStatus.PENDING,
      requiresApproval: false
    });
    expect(communicationService.sendEmail).toHaveBeenCalledTimes(1);
  });

  it("sends the invite only after an administrator approves a member request", async () => {
    membershipModel.findOne.mockReturnValue(queryResult({ role: MemberRole.ADMINISTRATOR }));
    inviteModel.findOne.mockResolvedValue({
      _id: "invite-3",
      email: "thabo@example.com",
      firstName: "Thabo",
      inviteCode: "ABCD1234",
      role: MemberRole.MEMBER,
      inviteStatus: StokvelInviteStatus.PENDING_APPROVAL
    });
    inviteModel.findOneAndUpdate.mockResolvedValue({
      _id: "invite-3",
      email: "thabo@example.com",
      firstName: "Thabo",
      inviteCode: "ABCD1234",
      role: MemberRole.MEMBER,
      inviteStatus: StokvelInviteStatus.PENDING
    });

    const result = await service.reviewInviteRequest("stokvel-1", "invite-3", "admin-1", {
      decision: "approve"
    });

    expect(result).toEqual({ success: true, inviteStatus: StokvelInviteStatus.PENDING });
    expect(communicationService.sendEmail).toHaveBeenCalledTimes(1);
  });

  it("requires and stores a reason when an administrator rejects an invite request", async () => {
    membershipModel.findOne.mockReturnValue(queryResult({ role: MemberRole.ADMINISTRATOR }));
    inviteModel.findOne.mockResolvedValue({
      _id: "invite-3",
      inviteStatus: StokvelInviteStatus.PENDING_APPROVAL
    });
    inviteModel.findOneAndUpdate.mockResolvedValue({
      inviteStatus: StokvelInviteStatus.REJECTED
    });

    await expect(
      service.reviewInviteRequest("stokvel-1", "invite-3", "admin-1", {
        decision: "reject",
        reason: "   "
      })
    ).rejects.toThrow("A rejection reason is required");
    expect(inviteModel.findOneAndUpdate).not.toHaveBeenCalled();

    await service.reviewInviteRequest("stokvel-1", "invite-3", "admin-1", {
      decision: "reject",
      reason: "  The applicant does not meet the membership requirements.  "
    });

    expect(inviteModel.findOneAndUpdate).toHaveBeenCalledWith(
      expect.any(Object),
      {
        $set: {
          inviteStatus: StokvelInviteStatus.REJECTED,
          rejectionReason: "The applicant does not meet the membership requirements."
        }
      },
      { new: true }
    );
  });

  it("re-approves rejected requests and clears the previous rejection reason", async () => {
    membershipModel.findOne.mockReturnValue(queryResult({ role: MemberRole.ADMINISTRATOR }));
    inviteModel.findOne.mockResolvedValue({
      _id: "invite-5",
      inviteStatus: StokvelInviteStatus.REJECTED
    });
    inviteModel.findOneAndUpdate.mockResolvedValue({
      _id: "invite-5",
      email: "thabo@example.com",
      firstName: "Thabo",
      inviteCode: "ABCD1234",
      role: MemberRole.MEMBER,
      inviteStatus: StokvelInviteStatus.PENDING
    });

    const result = await service.reviewInviteRequest("stokvel-1", "invite-5", "admin-1", {
      decision: "approve"
    });

    expect(result).toEqual({ success: true, inviteStatus: StokvelInviteStatus.PENDING });
    expect(inviteModel.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: "invite-5", stokvelId: "stokvel-1", inviteStatus: StokvelInviteStatus.REJECTED },
      expect.objectContaining({
        $set: expect.objectContaining({ inviteStatus: StokvelInviteStatus.PENDING }),
        $unset: { rejectionReason: "" }
      }),
      { new: true }
    );
    expect(communicationService.sendEmail).toHaveBeenCalledTimes(1);
  });

  it("recalls a sent invite and prevents further actions on resolved invites", async () => {
    membershipModel.findOne.mockReturnValue(queryResult({ role: MemberRole.ADMINISTRATOR }));
    inviteModel.findOneAndUpdate.mockResolvedValue({
      inviteStatus: StokvelInviteStatus.RECALLED
    });

    const result = await service.reviewInviteRequest("stokvel-1", "invite-6", "admin-1", {
      decision: "recall"
    });

    expect(result).toEqual({ success: true, inviteStatus: StokvelInviteStatus.RECALLED });
    expect(inviteModel.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: "invite-6", stokvelId: "stokvel-1", inviteStatus: StokvelInviteStatus.PENDING },
      { $set: { inviteStatus: StokvelInviteStatus.RECALLED } },
      { new: true }
    );
    expect(communicationService.sendEmail).not.toHaveBeenCalled();

    inviteModel.findOneAndUpdate.mockResolvedValue(null);
    await expect(
      service.reviewInviteRequest("stokvel-1", "accepted-invite", "admin-1", {
        decision: "recall"
      })
    ).rejects.toThrow("Only a sent invite that has not been accepted or declined can be recalled");
    await expect(
      service.reviewInviteRequest("stokvel-1", "declined-invite", "admin-1", {
        decision: "recall"
      })
    ).rejects.toThrow("Only a sent invite that has not been accepted or declined can be recalled");
    inviteModel.findOne.mockResolvedValue(null);
    await expect(
      service.reviewInviteRequest("stokvel-1", "accepted-invite", "admin-1", {
        decision: "approve"
      })
    ).rejects.toThrow("This invite is not eligible for this action");
  });

  it("does not expose or allow action on an unapproved invite", async () => {
    const pendingRequest = {
      inviteStatus: StokvelInviteStatus.PENDING_APPROVAL,
      email: "thabo@example.com"
    };
    inviteModel.findOne.mockReturnValueOnce({ lean: () => Promise.resolve(pendingRequest) }).mockResolvedValueOnce(pendingRequest);
    userModel.findById.mockResolvedValue({ profile: { email: "thabo@example.com" } });

    await expect(service.getByCode("ABCD1234")).rejects.toThrow("Invite not found or invalid");
    await expect(
      service.updateInvite("ABCD1234", "invitee-1", {
        newInviteStatus: StokvelInviteStatus.DECLINED
      })
    ).rejects.toThrow("This invite is not available until approved by a stokvel administrator");

    inviteModel.findOne.mockReturnValueOnce({
      lean: () => Promise.resolve({ inviteStatus: StokvelInviteStatus.RECALLED })
    });
    await expect(service.getByCode("ABCD1234")).rejects.toThrow("Invite not found or invalid");
  });

  it("returns paginated stokvel invites to an active member", async () => {
    membershipModel.findOne.mockReturnValue(queryResult({ role: MemberRole.MEMBER }));
    const listQuery = {
      sort: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([
        {
          _id: "invite-4",
          firstName: "Thabo",
          lastName: "Mokoena",
          email: "thabo@example.com",
          cellNumber: "+27821234567",
          inviteStatus: StokvelInviteStatus.PENDING,
          role: MemberRole.MEMBER,
          createdAt: new Date("2026-12-14T10:00:00.000Z"),
          invitedBy: null
        }
      ])
    };
    inviteModel.find.mockReturnValue(listQuery);
    inviteModel.countDocuments.mockReturnValue({ exec: () => Promise.resolve(11) });
    userModel.find.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([{ _id: "user-1", profile: { email: "thabo@example.com" } }])
    });
    credScoreModel.find.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([{ userId: "user-1", credScore: 82 }])
    });

    const result = await service.getStokvelInvites("stokvel-1", "admin-1", 2, 10);

    expect(result.meta).toEqual({ page: 2, size: 10, total: 11, totalPages: 2 });
    expect(result.data).toHaveLength(1);
    expect(result.data[0].trustScore).toBe(82);
    expect(result.data[0].rejectionReason).toBeNull();
    expect(listQuery.skip).toHaveBeenCalledWith(10);
    expect(listQuery.limit).toHaveBeenCalledWith(10);
  });

  it("requires active membership to view stokvel invites", async () => {
    membershipModel.findOne.mockReturnValue(queryResult(null));

    await expect(service.getStokvelInvites("stokvel-1", "former-member", 1, 10)).rejects.toThrow(
      "Only active stokvel members can view invites"
    );
    expect(inviteModel.find).not.toHaveBeenCalled();
  });

  it("returns member profile, join date, trust score, and payment counts to an administrator", async () => {
    membershipModel.findOne.mockReturnValueOnce(queryResult({ role: MemberRole.ADMINISTRATOR })).mockReturnValueOnce(
      queryResult({
        role: MemberRole.MEMBER,
        joinedAt: new Date("2025-02-01T10:00:00.000Z")
      })
    );
    userModel.findById.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue({
        profile: {
          firstName: "Amina",
          lastName: "Khan",
          email: "amina@example.com",
          cellNumber: "+27820000000",
          cellNumberVerified: true
        }
      })
    });
    credScoreModel.findOne.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue({
        credScore: 84,
        missedPayments: 2,
        latePayments: 3,
        onTimePayments: 14
      })
    });

    const result = await service.getStokvelMemberProfile("stokvel-1", "member-2", "admin-1");

    expect(result).toEqual({
      userId: "member-2",
      profile: {
        firstName: "Amina",
        lastName: "Khan",
        email: "amina@example.com",
        cellNumber: "+27820000000",
        cellNumberVerified: true
      },
      role: MemberRole.MEMBER,
      dateJoined: new Date("2025-02-01T10:00:00.000Z"),
      trustScore: 84,
      paymentStats: {
        missedPayments: 2,
        latePayments: 3,
        onTimePayments: 14
      }
    });
  });

  it("returns all invite statuses sent by the authenticated user", async () => {
    const invitesQuery = {
      select: jest.fn().mockReturnThis(),
      sort: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([
        {
          _id: "invite-7",
          firstName: "Amina",
          lastName: "Khan",
          email: "amina@example.com",
          cellNumber: "+27820000000",
          inviteStatus: StokvelInviteStatus.REJECTED,
          createdAt: new Date("2026-12-14T10:00:00.000Z"),
          rejectionReason: "Membership requirements were not met.",
          stokvelId: "stokvel-1"
        }
      ])
    };
    const stokvelsQuery = {
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([{ _id: "stokvel-1", name: "Community Savers" }])
    };
    inviteModel.find.mockReturnValue(invitesQuery);
    stokvelModel.find.mockReturnValue(stokvelsQuery);

    const result = await service.getSentInvitesForUser("member-1");

    expect(inviteModel.find).toHaveBeenCalledWith({ invitedBy: "member-1" });
    expect(result.meta.total).toBe(1);
    expect(result.data[0]).toMatchObject({
      status: StokvelInviteStatus.REJECTED,
      rejectionReason: "Membership requirements were not met.",
      stokvel: { _id: "stokvel-1", name: "Community Savers" }
    });
  });
});
