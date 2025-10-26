pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract RenderCryptNetFHE is SepoliaConfig {
    using FHE for euint32;
    using FHE for ebool;

    address public owner;
    mapping(address => bool) public isProvider;
    bool public paused;
    uint256 public cooldownSeconds;
    mapping(address => uint256) public lastSubmissionTime;
    mapping(address => uint256) public lastDecryptionRequestTime;

    uint256 public currentBatchId;
    mapping(uint256 => bool) public batchClosed;
    mapping(uint256 => uint256) public encryptedRenderTasksCount;
    mapping(uint256 => euint32) public encryptedAggregateScore;
    mapping(uint256 => mapping(uint256 => euint32)) public encryptedTaskScores;

    struct DecryptionContext {
        uint256 batchId;
        bytes32 stateHash;
        bool processed;
    }
    mapping(uint256 => DecryptionContext) public decryptionContexts;

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event ProviderAdded(address indexed provider);
    event ProviderRemoved(address indexed provider);
    event Paused(address account);
    event Unpaused(address account);
    event CooldownSecondsSet(uint256 oldCooldown, uint256 newCooldown);
    event BatchOpened(uint256 indexed batchId);
    event BatchClosed(uint256 indexed batchId);
    event RenderTaskSubmitted(address indexed provider, uint256 indexed batchId, uint256 taskIndex);
    event DecryptionRequested(uint256 indexed requestId, uint256 indexed batchId);
    event DecryptionCompleted(uint256 indexed requestId, uint256 indexed batchId, uint256 finalScore);

    error NotOwner();
    error NotProvider();
    error PausedError();
    error CooldownActive();
    error BatchClosedError();
    error InvalidBatch();
    error ReplayError();
    error StateMismatchError();
    error DecryptionFailedError();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyProvider() {
        if (!isProvider[msg.sender]) revert NotProvider();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert PausedError();
        _;
    }

    constructor() {
        owner = msg.sender;
        isProvider[owner] = true;
        emit ProviderAdded(owner);
        cooldownSeconds = 30; // Default cooldown
    }

    function transferOwnership(address newOwner) external onlyOwner {
        address previousOwner = owner;
        owner = newOwner;
        emit OwnershipTransferred(previousOwner, newOwner);
    }

    function addProvider(address provider) external onlyOwner {
        if (!isProvider[provider]) {
            isProvider[provider] = true;
            emit ProviderAdded(provider);
        }
    }

    function removeProvider(address provider) external onlyOwner {
        if (isProvider[provider]) {
            isProvider[provider] = false;
            emit ProviderRemoved(provider);
        }
    }

    function pause() external onlyOwner whenNotPaused {
        paused = true;
        emit Paused(msg.sender);
    }

    function unpause() external onlyOwner {
        if (!paused) revert PausedError(); // Already unpaused
        paused = false;
        emit Unpaused(msg.sender);
    }

    function setCooldownSeconds(uint256 newCooldownSeconds) external onlyOwner {
        uint256 oldCooldown = cooldownSeconds;
        cooldownSeconds = newCooldownSeconds;
        emit CooldownSecondsSet(oldCooldown, newCooldownSeconds);
    }

    function openBatch() external onlyOwner whenNotPaused {
        currentBatchId++;
        batchClosed[currentBatchId] = false;
        encryptedRenderTasksCount[currentBatchId] = 0;
        // encryptedAggregateScore[currentBatchId] will be initialized on first use
        emit BatchOpened(currentBatchId);
    }

    function closeBatch(uint256 batchId) external onlyOwner {
        if (batchClosed[batchId]) revert BatchClosedError();
        batchClosed[batchId] = true;
        emit BatchClosed(batchId);
    }

    function submitRenderTask(
        uint256 batchId,
        euint32 encryptedTaskScore,
        euint32 encryptedTaskWeight
    ) external onlyProvider whenNotPaused {
        if (block.timestamp < lastSubmissionTime[msg.sender] + cooldownSeconds) {
            revert CooldownActive();
        }
        if (batchClosed[batchId]) revert BatchClosedError();

        lastSubmissionTime[msg.sender] = block.timestamp;

        uint256 taskIndex = encryptedRenderTasksCount[batchId];
        encryptedTaskScores[batchId][taskIndex] = encryptedTaskScore;
        euint32 memory currentAggregate = encryptedAggregateScore[batchId];
        if (!FHE.isInitialized(currentAggregate)) {
            encryptedAggregateScore[batchId] = encryptedTaskScore;
        } else {
            encryptedAggregateScore[batchId] = currentAggregate.fheAdd(encryptedTaskScore);
        }
        encryptedRenderTasksCount[batchId] = taskIndex + 1;

        emit RenderTaskSubmitted(msg.sender, batchId, taskIndex);
    }

    function requestFinalScoreDecryption(uint256 batchId) external onlyOwner whenNotPaused {
        if (block.timestamp < lastDecryptionRequestTime[msg.sender] + cooldownSeconds) {
            revert CooldownActive();
        }
        if (!FHE.isInitialized(encryptedAggregateScore[batchId])) revert InvalidBatch();

        lastDecryptionRequestTime[msg.sender] = block.timestamp;

        euint32 memory finalScore = encryptedAggregateScore[batchId];
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(finalScore);

        bytes32 stateHash = _hashCiphertexts(cts);
        uint256 requestId = FHE.requestDecryption(cts, this.myCallback.selector);

        decryptionContexts[requestId] = DecryptionContext({
            batchId: batchId,
            stateHash: stateHash,
            processed: false
        });

        emit DecryptionRequested(requestId, batchId);
    }

    function myCallback(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        if (decryptionContexts[requestId].processed) revert ReplayError();
        // Security: Replay protection ensures a decryption proof cannot be processed multiple times.

        DecryptionContext memory ctx = decryptionContexts[requestId];
        uint256 batchId = ctx.batchId;

        euint32 memory currentScore = encryptedAggregateScore[batchId];
        bytes32[] memory currentCts = new bytes32[](1);
        currentCts[0] = FHE.toBytes32(currentScore);
        bytes32 currentHash = _hashCiphertexts(currentCts);

        // Security: State hash verification ensures that the contract's state (specifically the ciphertexts
        // that were intended for decryption) has not changed since the decryption was requested.
        // This prevents scenarios where an attacker might try to get a decryption for an outdated or manipulated state.
        if (currentHash != ctx.stateHash) revert StateMismatchError();

        try FHE.checkSignatures(requestId, cleartexts, proof) {
            // Decode cleartexts in the same order as cts
            uint256 finalScore = abi.decode(cleartexts, (uint256));

            ctx.processed = true;
            decryptionContexts[requestId] = ctx; // Update storage

            emit DecryptionCompleted(requestId, batchId, finalScore);
        } catch {
            revert DecryptionFailedError();
        }
    }

    function _hashCiphertexts(bytes32[] memory cts) internal pure returns (bytes32) {
        return keccak256(abi.encode(cts, address(this)));
    }

    function _initIfNeeded(euint32 storage s, uint32 val) internal {
        if (!FHE.isInitialized(s)) {
            s = FHE.asEuint32(val);
        }
    }

    function _requireInitialized(euint32 storage s) internal view {
        if (!FHE.isInitialized(s)) revert InvalidBatch();
    }
}