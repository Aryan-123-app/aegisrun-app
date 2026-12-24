package problems

import (
	"aegisrun/internal/models"
)

// Catalog stores coding problems in memory for Phase 2 (swappable for PostgreSQL in Phase 3).
type Catalog struct {
	byID  map[string]models.Problem
	order []string
}

// DefaultCatalog returns the built-in starter set of coding challenges.
func DefaultCatalog() *Catalog {
	list := []models.Problem{
		{
			ID:         "two-sum",
			Title:      "Two Sum",
			Difficulty: "Easy",
			Description: "Given an integer array `nums` of length `n` and an integer `target`, print the 0-based indices of the two distinct numbers such that they add up to `target` (smaller index first, separated by a single space).\n\nInput format:\n- Line 1: `n target`\n- Line 2: `n` space-separated integers",
			Constraints: []string{
				"2 <= n <= 10^5",
				"-10^9 <= nums[i], target <= 10^9",
				"Exactly one valid pair exists.",
			},
			Examples: []models.ProblemExample{
				{
					Input:       "4 9\n2 7 11 15",
					Output:      "0 1",
					Explanation: "nums[0] + nums[1] = 2 + 7 = 9.",
				},
				{
					Input:  "3 6\n3 2 4",
					Output: "1 2",
				},
			},
			StarterCode: map[models.Language]string{
				models.LanguagePython: `import sys

def solve():
    data = sys.stdin.read().split()
    if not data:
        return
    n, target = int(data[0]), int(data[1])
    nums = list(map(int, data[2:2+n]))
    seen = {}
    for i, x in enumerate(nums):
        comp = target - x
        if comp in seen:
            print(f"{seen[comp]} {i}")
            return
        seen[x] = i

if __name__ == "__main__":
    solve()
`,
				models.LanguageCPP: `#include <iostream>
#include <unordered_map>

int main() {
    int n;
    long long target;
    if (!(std::cin >> n >> target)) return 0;
    std::unordered_map<long long, int> seen;
    for (int i = 0; i < n; ++i) {
        long long x;
        std::cin >> x;
        auto it = seen.find(target - x);
        if (it != seen.end()) {
            std::cout << it->second << " " << i << "\n";
            return 0;
        }
        seen[x] = i;
    }
    return 0;
}
`,
				models.LanguageJava: `import java.util.*;

public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        if (!sc.hasNextInt()) return;
        int n = sc.nextInt();
        long target = sc.nextLong();
        Map<Long, Integer> seen = new HashMap<>();
        for (int i = 0; i < n; i++) {
            long x = sc.nextLong();
            Long need = target - x;
            if (seen.containsKey(need)) {
                System.out.println(seen.get(need) + " " + i);
                return;
            }
            seen.put(x, i);
        }
    }
}
`,
				models.LanguageGo: `package main

import (
	"bufio"
	"fmt"
	"os"
)

func main() {
	in := bufio.NewReader(os.Stdin)
	var n int
	var target int64
	if _, err := fmt.Fscan(in, &n, &target); err != nil {
		return
	}
	seen := make(map[int64]int, n)
	for i := 0; i < n; i++ {
		var x int64
		fmt.Fscan(in, &x)
		if j, ok := seen[target-x]; ok {
			fmt.Printf("%d %d\n", j, i)
			return
		}
		seen[x] = i
	}
}
`,
			},
			TestCases: []models.TestCase{
				{ID: 1, Input: "4 9\n2 7 11 15\n", ExpectedOutput: "0 1"},
				{ID: 2, Input: "3 6\n3 2 4\n", ExpectedOutput: "1 2"},
				{ID: 3, Input: "2 6\n3 3\n", ExpectedOutput: "0 1", Hidden: true},
				{ID: 4, Input: "5 -8\n-1 -2 -3 -4 -5\n", ExpectedOutput: "2 4", Hidden: true},
			},
		},
		{
			ID:          "a-plus-b",
			Title:       "Sum of Two Integers",
			Difficulty:  "Easy",
			Description: "Read two 64-bit signed integers `a` and `b` from stdin and print their sum `a + b`.",
			Constraints: []string{
				"-10^15 <= a, b <= 10^15",
			},
			Examples: []models.ProblemExample{
				{Input: "2 3", Output: "5"},
				{Input: "-10 25", Output: "15"},
			},
			StarterCode: map[models.Language]string{
				models.LanguagePython: `a, b = map(int, input().split())
print(a + b)
`,
				models.LanguageCPP: `#include <iostream>

int main() {
    long long a, b;
    if (std::cin >> a >> b) {
        std::cout << (a + b) << "\n";
    }
    return 0;
}
`,
				models.LanguageJava: `import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        if (sc.hasNextLong()) {
            long a = sc.nextLong();
            long b = sc.nextLong();
            System.out.println(a + b);
        }
    }
}
`,
				models.LanguageGo: `package main

import "fmt"

func main() {
	var a, b int64
	if _, err := fmt.Scan(&a, &b); err == nil {
		fmt.Println(a + b)
	}
}
`,
			},
			TestCases: []models.TestCase{
				{ID: 1, Input: "2 3\n", ExpectedOutput: "5"},
				{ID: 2, Input: "-10 25\n", ExpectedOutput: "15"},
				{ID: 3, Input: "1000000000000 2500000000000\n", ExpectedOutput: "3500000000000", Hidden: true},
				{ID: 4, Input: "-42 42\n", ExpectedOutput: "0", Hidden: true},
			},
		},
		{
			ID:          "valid-palindrome",
			Title:       "Valid Palindrome",
			Difficulty:  "Easy",
			Description: "Given a line of text on stdin, print `true` if it is a palindrome after converting all uppercase letters to lowercase and removing all non-alphanumeric characters; otherwise print `false`.",
			Constraints: []string{
				"1 <= len(s) <= 2 * 10^4",
				"s consists only of printable ASCII characters.",
			},
			Examples: []models.ProblemExample{
				{Input: "A man, a plan, a canal: Panama", Output: "true"},
				{Input: "race a car", Output: "false"},
			},
			StarterCode: map[models.Language]string{
				models.LanguagePython: `import sys

s = sys.stdin.read().strip()
cleaned = [c.lower() for c in s if c.isalnum()]
print("true" if cleaned == cleaned[::-1] else "false")
`,
				models.LanguageCPP: `#include <cctype>
#include <iostream>
#include <string>

int main() {
    std::string s;
    std::getline(std::cin, s);
    int l = 0, r = static_cast<int>(s.size()) - 1;
    while (l < r) {
        while (l < r && !std::isalnum(static_cast<unsigned char>(s[l]))) l++;
        while (l < r && !std::isalnum(static_cast<unsigned char>(s[r]))) r--;
        if (std::tolower(static_cast<unsigned char>(s[l])) != std::tolower(static_cast<unsigned char>(s[r]))) {
            std::cout << "false\n";
            return 0;
        }
        l++;
        r--;
    }
    std::cout << "true\n";
    return 0;
}
`,
				models.LanguageJava: `import java.io.*;

public class Main {
    public static void main(String[] args) throws Exception {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        String s = br.readLine();
        if (s == null) s = "";
        int l = 0, r = s.length() - 1;
        while (l < r) {
            while (l < r && !Character.isLetterOrDigit(s.charAt(l))) l++;
            while (l < r && !Character.isLetterOrDigit(s.charAt(r))) r--;
            if (Character.toLowerCase(s.charAt(l)) != Character.toLowerCase(s.charAt(r))) {
                System.out.println("false");
                return;
            }
            l++;
            r--;
        }
        System.out.println("true");
    }
}
`,
				models.LanguageGo: `package main

import (
	"bufio"
	"fmt"
	"os"
	"strings"
	"unicode"
)

func main() {
	line, _ := bufio.NewReader(os.Stdin).ReadString('\n')
	line = strings.TrimRight(line, "\r\n")
	var b []rune
	for _, r := range line {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b = append(b, unicode.ToLower(r))
		}
	}
	for i, j := 0, len(b)-1; i < j; i, j = i+1, j-1 {
		if b[i] != b[j] {
			fmt.Println("false")
			return
		}
	}
	fmt.Println("true")
}
`,
			},
			TestCases: []models.TestCase{
				{ID: 1, Input: "A man, a plan, a canal: Panama\n", ExpectedOutput: "true"},
				{ID: 2, Input: "race a car\n", ExpectedOutput: "false"},
				{ID: 3, Input: "0P\n", ExpectedOutput: "false", Hidden: true},
				{ID: 4, Input: "Was it a car or a cat I saw?\n", ExpectedOutput: "true", Hidden: true},
			},
		},
		{
			ID:          "fibonacci",
			Title:       "N-th Fibonacci Number",
			Difficulty:  "Medium",
			Description: "Given a non-negative integer `n` on stdin, print the `n`-th Fibonacci number `F(n)` where `F(0) = 0`, `F(1) = 1`, and `F(n) = F(n-1) + F(n-2)`.",
			Constraints: []string{
				"0 <= n <= 90",
			},
			Examples: []models.ProblemExample{
				{Input: "0", Output: "0"},
				{Input: "10", Output: "55"},
			},
			StarterCode: map[models.Language]string{
				models.LanguagePython: `n = int(input().strip())
a, b = 0, 1
for _ in range(n):
    a, b = b, a + b
print(a)
`,
				models.LanguageCPP: `#include <iostream>

int main() {
    int n;
    if (!(std::cin >> n)) return 0;
    unsigned long long a = 0, b = 1;
    for (int i = 0; i < n; ++i) {
        unsigned long long next = a + b;
        a = b;
        b = next;
    }
    std::cout << a << "\n";
    return 0;
}
`,
				models.LanguageJava: `import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        if (!sc.hasNextInt()) return;
        int n = sc.nextInt();
        long a = 0, b = 1;
        for (int i = 0; i < n; i++) {
            long next = a + b;
            a = b;
            b = next;
        }
        System.out.println(a);
    }
}
`,
				models.LanguageGo: `package main

import "fmt"

func main() {
	var n int
	if _, err := fmt.Scan(&n); err != nil {
		return
	}
	var a, b uint64 = 0, 1
	for i := 0; i < n; i++ {
		a, b = b, a+b
	}
	fmt.Println(a)
}
`,
			},
			TestCases: []models.TestCase{
				{ID: 1, Input: "0\n", ExpectedOutput: "0"},
				{ID: 2, Input: "10\n", ExpectedOutput: "55"},
				{ID: 3, Input: "50\n", ExpectedOutput: "12586269025", Hidden: true},
				{ID: 4, Input: "75\n", ExpectedOutput: "2111485077978050", Hidden: true},
			},
		},
	}

	c := &Catalog{
		byID:  make(map[string]models.Problem, len(list)),
		order: make([]string, 0, len(list)),
	}
	for _, p := range list {
		c.byID[p.ID] = p
		c.order = append(c.order, p.ID)
	}
	return c
}

// List returns all problems with hidden test cases stripped.
func (c *Catalog) List() []models.Problem {
	out := make([]models.Problem, 0, len(c.order))
	for _, id := range c.order {
		out = append(out, redactHidden(c.byID[id]))
	}
	return out
}

// GetPublic returns a single problem with hidden test cases stripped.
func (c *Catalog) GetPublic(id string) (models.Problem, bool) {
	p, ok := c.byID[id]
	if !ok {
		return models.Problem{}, false
	}
	return redactHidden(p), true
}

// GetFull returns a problem including hidden test cases for worker-side grading.
func (c *Catalog) GetFull(id string) (models.Problem, bool) {
	p, ok := c.byID[id]
	if !ok {
		return models.Problem{}, false
	}
	return p, true
}

func redactHidden(p models.Problem) models.Problem {
	visible := make([]models.TestCase, 0, len(p.TestCases))
	for _, tc := range p.TestCases {
		if !tc.Hidden {
			visible = append(visible, tc)
		}
	}
	p.TestCases = visible
	return p
}

