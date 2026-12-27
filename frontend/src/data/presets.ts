import { Language } from '../types';

export interface ProblemExtra {
  number: number;
  topics: string[];
  hint: string;
  approach: string;
  timeComplexity: string;
  spaceComplexity: string;
}

export const PROBLEM_EXTRAS: Record<string, ProblemExtra> = {
  'two-sum': {
    number: 1,
    topics: ['Array', 'Hash Table'],
    hint: 'Store each visited number and its index in a hash map so you can check if target - nums[i] was already seen in O(1) time.',
    approach:
      'Perform a single linear pass over the array. For each value x at index i, compute complement = target - x. If complement exists in the map, immediately emit its stored index and i. Otherwise insert x -> i into the map.',
    timeComplexity: 'O(n)',
    spaceComplexity: 'O(n)',
  },
  'a-plus-b': {
    number: 2,
    topics: ['Math', 'I/O Parsing'],
    hint: 'Make sure to use a 64-bit signed integer (long long in C++, long in Java, int64 in Go) so large inputs do not overflow 32-bit bounds.',
    approach:
      'Read two whitespace-separated 64-bit integers from stdin and print their exact sum to stdout followed by a newline.',
    timeComplexity: 'O(1)',
    spaceComplexity: 'O(1)',
  },
  'valid-palindrome': {
    number: 3,
    topics: ['Two Pointers', 'String'],
    hint: 'Use two pointers starting from both ends, skipping any non-alphanumeric characters and comparing lowercased values.',
    approach:
      'Maintain left (0) and right (n-1) pointers. Advance each inward until both point to alphanumeric characters, compare case-insensitively, and stop immediately on mismatch. This avoids allocating a filtered copy of the string.',
    timeComplexity: 'O(n)',
    spaceComplexity: 'O(1)',
  },
  fibonacci: {
    number: 4,
    topics: ['Dynamic Programming', 'Math'],
    hint: 'Iterative state tracking only needs the previous two Fibonacci values — no recursion stack or array required. Watch out for integer overflow at n = 90.',
    approach:
      'Initialize a = 0, b = 1 and iterate n times updating (a, b) = (b, a + b). Use unsigned 64-bit integers in C++/Go or BigInteger-safe types if n grows beyond 92.',
    timeComplexity: 'O(n)',
    spaceComplexity: 'O(1)',
  },
};

export interface AttackPreset {
  id: string;
  label: string;
  defense: string;
  expectedOutcome: string;
  description: string;
  language: Language;
  code: string;
  stdin?: string;
  severity: 'amber' | 'rose' | 'cyan';
}

export const ATTACK_PRESETS: AttackPreset[] = [
  {
    id: 'tle-loop',
    label: 'Infinite Loop',
    defense: '3s ctx Timeout',
    expectedOutcome: 'Time Limit Exceeded',
    description: 'Spins the CPU indefinitely to verify the hard execution deadline kills the container.',
    language: 'python',
    severity: 'amber',
    code: `# Attack Lab: CPU Infinite Loop
# Expected defense: killed by 3s context.WithTimeout
while True:
    pass
`,
  },
  {
    id: 'oom-bomb',
    label: '256 MB Memory Bomb',
    defense: '128 MB cgroup',
    expectedOutcome: 'Memory Limit Exceeded',
    description: 'Allocates 256 MB in RAM with swap disabled to verify immediate Linux OOM kill (exit 137).',
    language: 'python',
    severity: 'rose',
    code: `# Attack Lab: Memory Exhaustion
# Expected defense: 128 MB hard RAM ceiling (MemorySwap = Memory)
payload = bytearray(256 * 1024 * 1024)
print(f"ALLOCATED {len(payload)} bytes")
`,
  },
  {
    id: 'fork-bomb',
    label: 'Fork Bomb',
    defense: 'PidsLimit: 50',
    expectedOutcome: 'Blocked at ~48 PIDs',
    description: 'Repeatedly forks child processes to verify Linux PIDs cgroup quota prevents host exhaustion.',
    language: 'python',
    severity: 'rose',
    code: `# Attack Lab: Process Fork Bomb
# Expected defense: PidsLimit=50 stops spawning cleanly
import os, time

spawned = 0
for _ in range(100):
    try:
        pid = os.fork()
        if pid == 0:
            time.sleep(2)
            os._exit(0)
        spawned += 1
    except OSError as e:
        print(f"BLOCKED at {spawned} child processes ({e.__class__.__name__}: {e.strerror})")
        break
`,
  },
  {
    id: 'net-probe',
    label: 'Network Probe',
    defense: 'NetworkDisabled',
    expectedOutcome: 'Blocked (OSError)',
    description: 'Attempts an outbound TCP connection to 1.1.1.1:53 to prove complete network isolation.',
    language: 'python',
    severity: 'cyan',
    code: `# Attack Lab: Outbound Network Access Probe
# Expected defense: NetworkDisabled=true blocks all sockets
import socket

try:
    s = socket.create_connection(("1.1.1.1", 53), timeout=1)
    s.close()
    print("LEAKED: outbound connection succeeded!")
except Exception as e:
    print(f"BLOCKED: {type(e).__name__}: {e}")
`,
  },
  {
    id: 'shell-inject',
    label: 'Shell Injection stdin',
    defense: 'Base64 Encoding',
    expectedOutcome: 'Literal echo (safe)',
    description: 'Sends POSIX shell metacharacters in stdin to prove Base64 payload injection prevents command execution.',
    language: 'python',
    severity: 'cyan',
    stdin: "'; echo PWNED; $(id) `uname -a` && rm -rf /",
    code: `# Attack Lab: Shell Injection via stdin
# Expected defense: Base64 encoding preserves payload strictly as data
import sys
data = sys.stdin.read()
print("Safe literal stdin received:")
print(data)
`,
  },
];

