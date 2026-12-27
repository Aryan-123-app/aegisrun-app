import { Language } from '../types';

/**
 * Pure LeetCode-style starter stubs — zero I/O boilerplate, zero solution spoilers.
 * A hidden driver harness wraps the submitted class/function at Run/Submit time.
 */
export const STARTER_TEMPLATES: Record<string, Record<Language, string>> = {
  'two-sum': {
    python: `class Solution:
    def twoSum(self, nums: list[int], target: int) -> list[int]:
        
`,
    cpp: `class Solution {
public:
    vector<int> twoSum(vector<int>& nums, int target) {
        
    }
};
`,
    java: `class Solution {
    public int[] twoSum(int[] nums, int target) {
        
    }
}
`,
    go: `func twoSum(nums []int, target int) []int {
    
}
`,
  },
  'a-plus-b': {
    python: `class Solution:
    def sumTwo(self, a: int, b: int) -> int:
        
`,
    cpp: `class Solution {
public:
    long long sumTwo(long long a, long long b) {
        
    }
};
`,
    java: `class Solution {
    public long sumTwo(long a, long b) {
        
    }
}
`,
    go: `func sumTwo(a int64, b int64) int64 {
    
}
`,
  },
  'valid-palindrome': {
    python: `class Solution:
    def isPalindrome(self, s: str) -> bool:
        
`,
    cpp: `class Solution {
public:
    bool isPalindrome(string s) {
        
    }
};
`,
    java: `class Solution {
    public boolean isPalindrome(String s) {
        
    }
}
`,
    go: `func isPalindrome(s string) bool {
    
}
`,
  },
  fibonacci: {
    python: `class Solution:
    def fib(self, n: int) -> int:
        
`,
    cpp: `class Solution {
public:
    unsigned long long fib(int n) {
        
    }
};
`,
    java: `class Solution {
    public long fib(int n) {
        
    }
}
`,
    go: `func fib(n int) uint64 {
    
}
`,
  },
};

/**
 * Complete accepted solutions (matching the exact class Solution / func signatures)
 * shown ONLY inside the Editorial tab behind a Reveal Solution spoiler guard.
 */
export const REFERENCE_SOLUTIONS: Record<string, Record<Language, string>> = {
  'two-sum': {
    python: `class Solution:
    def twoSum(self, nums: list[int], target: int) -> list[int]:
        seen = {}
        for i, x in enumerate(nums):
            comp = target - x
            if comp in seen:
                return [seen[comp], i]
            seen[x] = i
        return []
`,
    cpp: `class Solution {
public:
    vector<int> twoSum(vector<int>& nums, int target) {
        unordered_map<int, int> seen;
        for (int i = 0; i < static_cast<int>(nums.size()); ++i) {
            int comp = target - nums[i];
            if (seen.count(comp)) {
                return {seen[comp], i};
            }
            seen[nums[i]] = i;
        }
        return {};
    }
};
`,
    java: `class Solution {
    public int[] twoSum(int[] nums, int target) {
        Map<Integer, Integer> seen = new HashMap<>();
        for (int i = 0; i < nums.length; i++) {
            int comp = target - nums[i];
            if (seen.containsKey(comp)) {
                return new int[] { seen.get(comp), i };
            }
            seen.put(nums[i], i);
        }
        return new int[] {};
    }
}
`,
    go: `func twoSum(nums []int, target int) []int {
    seen := make(map[int]int, len(nums))
    for i, x := range nums {
        if j, ok := seen[target-x]; ok {
            return []int{j, i}
        }
        seen[x] = i
    }
    return nil
}
`,
  },
  'a-plus-b': {
    python: `class Solution:
    def sumTwo(self, a: int, b: int) -> int:
        return a + b
`,
    cpp: `class Solution {
public:
    long long sumTwo(long long a, long long b) {
        return a + b;
    }
};
`,
    java: `class Solution {
    public long sumTwo(long a, long b) {
        return a + b;
    }
}
`,
    go: `func sumTwo(a int64, b int64) int64 {
    return a + b
}
`,
  },
  'valid-palindrome': {
    python: `class Solution:
    def isPalindrome(self, s: str) -> bool:
        cleaned = [c.lower() for c in s if c.isalnum()]
        return cleaned == cleaned[::-1]
`,
    cpp: `class Solution {
public:
    bool isPalindrome(string s) {
        int l = 0, r = static_cast<int>(s.size()) - 1;
        while (l < r) {
            while (l < r && !isalnum(static_cast<unsigned char>(s[l]))) l++;
            while (l < r && !isalnum(static_cast<unsigned char>(s[r]))) r--;
            if (tolower(static_cast<unsigned char>(s[l])) != tolower(static_cast<unsigned char>(s[r]))) {
                return false;
            }
            l++;
            r--;
        }
        return true;
    }
};
`,
    java: `class Solution {
    public boolean isPalindrome(String s) {
        int l = 0, r = s.length() - 1;
        while (l < r) {
            while (l < r && !Character.isLetterOrDigit(s.charAt(l))) l++;
            while (l < r && !Character.isLetterOrDigit(s.charAt(r))) r--;
            if (Character.toLowerCase(s.charAt(l)) != Character.toLowerCase(s.charAt(r))) {
                return false;
            }
            l++;
            r--;
        }
        return true;
    }
}
`,
    go: `func isPalindrome(s string) bool {
    var b []rune
    for _, r := range s {
        if unicode.IsLetter(r) || unicode.IsDigit(r) {
            b = append(b, unicode.ToLower(r))
        }
    }
    for i, j := 0, len(b)-1; i < j; i, j = i+1, j-1 {
        if b[i] != b[j] {
            return false
        }
    }
    return true
}
`,
  },
  fibonacci: {
    python: `class Solution:
    def fib(self, n: int) -> int:
        a, b = 0, 1
        for _ in range(n):
            a, b = b, a + b
        return a
`,
    cpp: `class Solution {
public:
    unsigned long long fib(int n) {
        unsigned long long a = 0, b = 1;
        for (int i = 0; i < n; ++i) {
            unsigned long long next = a + b;
            a = b;
            b = next;
        }
        return a;
    }
};
`,
    java: `class Solution {
    public long fib(int n) {
        long a = 0, b = 1;
        for (int i = 0; i < n; i++) {
            long next = a + b;
            a = b;
            b = next;
        }
        return a;
    }
}
`,
    go: `func fib(n int) uint64 {
    var a, b uint64 = 0, 1
    for i := 0; i < n; i++ {
        a, b = b, a+b
    }
    return a
}
`,
  },
};

/**
 * Wraps LeetCode-style class Solution / Go func code with the hidden stdin/stdout
 * driver required by the sandbox judge. Standalone programs pass through untouched.
 */
export function wrapWithDriver(
  problemId: string | undefined,
  language: Language,
  userCode: string,
): string {
  if (!problemId) return userCode;

  if (language === 'python') {
    if (userCode.includes('if __name__') || !userCode.includes('class Solution')) {
      return userCode;
    }
    const driverByProblem: Record<string, string> = {
      'two-sum': `
import sys
if __name__ == "__main__":
    data = sys.stdin.read().split()
    if data:
        n, target = int(data[0]), int(data[1])
        nums = list(map(int, data[2:2+n]))
        ans = Solution().twoSum(nums, target)
        if ans and len(ans) >= 2:
            print(f"{ans[0]} {ans[1]}")
`,
      'a-plus-b': `
import sys
if __name__ == "__main__":
    data = sys.stdin.read().split()
    if len(data) >= 2:
        print(Solution().sumTwo(int(data[0]), int(data[1])))
`,
      'valid-palindrome': `
import sys
if __name__ == "__main__":
    s = sys.stdin.read().rstrip("\\r\\n")
    print("true" if Solution().isPalindrome(s) else "false")
`,
      fibonacci: `
import sys
if __name__ == "__main__":
    data = sys.stdin.read().strip()
    if data:
        print(Solution().fib(int(data)))
`,
    };
    return driverByProblem[problemId] ? `${userCode}\n${driverByProblem[problemId]}` : userCode;
  }

  if (language === 'cpp') {
    if (/\bint\s+main\s*\(/.test(userCode) || !userCode.includes('class Solution')) {
      return userCode;
    }
    const headers = `#include <algorithm>\n#include <cctype>\n#include <iostream>\n#include <map>\n#include <set>\n#include <string>\n#include <unordered_map>\n#include <unordered_set>\n#include <vector>\nusing namespace std;\n\n`;
    const mainByProblem: Record<string, string> = {
      'two-sum': `
int main() {
    int n, target;
    if (!(cin >> n >> target)) return 0;
    vector<int> nums(n);
    for (int i = 0; i < n; ++i) cin >> nums[i];
    vector<int> ans = Solution().twoSum(nums, target);
    if (ans.size() >= 2) cout << ans[0] << " " << ans[1] << "\\n";
    return 0;
}
`,
      'a-plus-b': `
int main() {
    long long a, b;
    if (cin >> a >> b) cout << Solution().sumTwo(a, b) << "\\n";
    return 0;
}
`,
      'valid-palindrome': `
int main() {
    string s;
    getline(cin, s);
    cout << (Solution().isPalindrome(s) ? "true" : "false") << "\\n";
    return 0;
}
`,
      fibonacci: `
int main() {
    int n;
    if (cin >> n) cout << Solution().fib(n) << "\\n";
    return 0;
}
`,
    };
    return mainByProblem[problemId] ? `${headers}${userCode}\n${mainByProblem[problemId]}` : userCode;
  }

  if (language === 'java') {
    if (userCode.includes('public class Main') || !userCode.includes('class Solution')) {
      return userCode;
    }
    const imports = `import java.io.*;\nimport java.util.*;\n\n`;
    const mainByProblem: Record<string, string> = {
      'two-sum': `
public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        if (!sc.hasNextInt()) return;
        int n = sc.nextInt();
        int target = sc.nextInt();
        int[] nums = new int[n];
        for (int i = 0; i < n; i++) nums[i] = sc.nextInt();
        int[] ans = new Solution().twoSum(nums, target);
        if (ans != null && ans.length >= 2) System.out.println(ans[0] + " " + ans[1]);
    }
}
`,
      'a-plus-b': `
public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        if (sc.hasNextLong()) {
            long a = sc.nextLong();
            long b = sc.nextLong();
            System.out.println(new Solution().sumTwo(a, b));
        }
    }
}
`,
      'valid-palindrome': `
public class Main {
    public static void main(String[] args) throws Exception {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        String s = br.readLine();
        if (s == null) s = "";
        System.out.println(new Solution().isPalindrome(s) ? "true" : "false");
    }
}
`,
      fibonacci: `
public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        if (sc.hasNextInt()) System.out.println(new Solution().fib(sc.nextInt()));
    }
}
`,
    };
    return mainByProblem[problemId] ? `${imports}${mainByProblem[problemId]}\n${userCode}` : userCode;
  }

  if (language === 'go') {
    if (userCode.includes('package main')) {
      return userCode;
    }
    const driverByProblem: Record<string, string> = {
      'two-sum': `package main

import (
    "bufio"
    "fmt"
    "os"
)

${userCode}

func main() {
    in := bufio.NewReader(os.Stdin)
    var n, target int
    if _, err := fmt.Fscan(in, &n, &target); err != nil {
        return
    }
    nums := make([]int, n)
    for i := 0; i < n; i++ {
        fmt.Fscan(in, &nums[i])
    }
    ans := twoSum(nums, target)
    if len(ans) >= 2 {
        fmt.Printf("%d %d\\n", ans[0], ans[1])
    }
}
`,
      'a-plus-b': `package main

import "fmt"

${userCode}

func main() {
    var a, b int64
    if _, err := fmt.Scan(&a, &b); err == nil {
        fmt.Println(sumTwo(a, b))
    }
}
`,
      'valid-palindrome': `package main

import (
    "bufio"
    "fmt"
    "os"
    "strings"
    "unicode"
)

var _ = unicode.IsLetter

${userCode}

func main() {
    line, _ := bufio.NewReader(os.Stdin).ReadString('\\n')
    line = strings.TrimRight(line, "\\r\\n")
    if isPalindrome(line) {
        fmt.Println("true")
    } else {
        fmt.Println("false")
    }
}
`,
      fibonacci: `package main

import "fmt"

${userCode}

func main() {
    var n int
    if _, err := fmt.Scan(&n); err == nil {
        fmt.Println(fib(n))
    }
}
`,
    };
    return driverByProblem[problemId] ?? userCode;
  }

  return userCode;
}
