import { CredScoreCalculator } from "../../libs/common/src/utils/cred-score-calculator";
import { CredScoreRepository } from "./cred-score.repository";
import { CredScoreService } from "./cred-score.service";

describe("CredScoreService", () => {
  let service: CredScoreService;
  const scoreRepository = { findOne: jest.fn(), createDocument: jest.fn() };
  const calculator = new CredScoreCalculator();
  const makeScore = () => ({
    userId: "user-1",
    onTimePayments: 0,
    latePayments: 0,
    missedPayments: 0,
    rejectedPayments: 0,
    activeClaims: 0,
    resolvedClaims: 0,
    withdrawnClaims: 0,
    consistentPeriods: 0,
    currentStreak: 0,
    longestStreak: 0,
    credScore: 50,
    save: jest.fn().mockResolvedValue(undefined)
  });

  beforeEach(() => {
    jest.clearAllMocks();
    service = new CredScoreService(scoreRepository as unknown as CredScoreRepository, calculator);
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  it("adds two points for an on-time approved payment", async () => {
    const record = makeScore();
    scoreRepository.findOne.mockResolvedValue(record);

    await service.handleOnTimePayment("user-1");

    expect(record.onTimePayments).toBe(1);
    expect(record.credScore).toBe(52);
  });

  it("creates a score record before applying a payment event", async () => {
    const record = makeScore();
    scoreRepository.findOne.mockResolvedValue(null);
    scoreRepository.createDocument.mockResolvedValue(record);

    await service.handleOnTimePayment("user-1");

    expect(scoreRepository.createDocument).toHaveBeenCalledWith({ userId: "user-1" });
    expect(record.credScore).toBe(52);
  });

  it("subtracts two points for a late approved payment", async () => {
    const record = makeScore();
    scoreRepository.findOne.mockResolvedValue(record);

    await service.handleLatePayment("user-1");

    expect(record.latePayments).toBe(1);
    expect(record.credScore).toBe(48);
  });

  it("tracks rejected proofs without changing the score", async () => {
    const record = makeScore();
    scoreRepository.findOne.mockResolvedValue(record);

    await service.handleRejectedPayment("user-1");

    expect(record.rejectedPayments).toBe(1);
    expect(record.credScore).toBe(50);
  });

  it("subtracts twelve points for a missed payment", async () => {
    const record = makeScore();
    scoreRepository.findOne.mockResolvedValue(record);

    await service.handleMissedPayment("user-1");

    expect(record.missedPayments).toBe(1);
    expect(record.credScore).toBe(38);
  });
});
