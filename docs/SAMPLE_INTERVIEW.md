# Sample interview

A real run of the app on 24 December 2026, using the real Gemini API. The questions,
scores, feedback and report are exactly what the app returned.

The student is invented. The answers were written for this sample, with strong, weak and
incomplete ones on purpose, to show how the interview adapts. During the run Gemini was
overloaded several times. The app asked for a retry each time, and no answer was lost.

- **Target role:** Python Developer
- **Skills:** Python, SQL
- **Starting difficulty:** BEGINNER

## How it adapted

| # | Skill | Difficulty | Strategy | Reason | Total score |
| --- | --- | --- | --- | --- | --- |
| 1 | Python | BEGINNER | `INITIAL` | first question | 10 |
| 2 | Python | INTERMEDIATE | `DEEPER` | the last answer was strong | 1.7 |
| 3 | Python | BEGINNER | `SIMPLER` | the last answer was weak | 9.3 |
| 4 | SQL | INTERMEDIATE | `NEW_TOPIC` | three questions in a row were on one skill | 6 |
| 5 | SQL | INTERMEDIATE | `FOCUSED` | the last answer was mixed, so it targets the lowest score | 10 |

The rules are explained in the [README](../README.md#adaptive-rules).

## Question 1: Python, BEGINNER

**Question:** What is the difference between a list and a tuple in Python, and when would you choose to use one over the other?

**Answer:** Both are ordered sequences that can hold mixed types, but a list is mutable and a tuple is immutable. With a list I can append, remove or replace items after creating it. A tuple cannot be changed once it is created. I use a list when the collection will grow or change, such as items in a shopping cart. I use a tuple for a fixed group of values, such as a (latitude, longitude) pair, or to return several values from a function. Because a tuple is immutable it is hashable when all its items are hashable, so it can be a dictionary key, for example {(52.5, 13.4): "Berlin"}. A list cannot. Tuples also use slightly less memory. One detail: if a tuple contains a list, that inner list can still be changed.

| Correctness | Depth | Relevance | Total |
| --- | --- | --- | --- |
| 10 | 10 | 10 | **10** |

**Feedback:** You provided a thorough and accurate comparison between lists and tuples, covering mutability, common use cases, hashability, and memory efficiency. Mentioning the caveat about mutable elements inside a tuple demonstrates an advanced understanding for a beginner question.

**Strengths**

- Clearly distinguishes between mutability and immutability
- Provides practical and relevant use cases for both data types
- Explains hashability and dictionary key usage correctly
- Points out the nuance regarding mutable objects inside tuples

**To improve**

None

## Question 2: Python, INTERMEDIATE

**Question:** How does Python handle memory management for immutable types like tuples versus mutable types like lists, and what implications does this have for assignment and function arguments?

**Answer:** I am not sure. I think Python copies everything when you pass it to a function, so the original never changes. Memory is handled by the operating system.

| Correctness | Depth | Relevance | Total |
| --- | --- | --- | --- |
| 1 | 1 | 3 | **1.7** |

**Feedback:** You incorrectly stated that Python copies everything when passed to a function and that memory is handled directly by the operating system, missing Python's reference-based assignment model and memory manager. To improve, study how Python uses a private heap, reference counting, and garbage collection, along with how pass-by-object-reference affects mutable and immutable types differently.

**Strengths**

None

**To improve**

- Learn about Python's pass-by-object-reference mechanism
- Understand the difference between mutable and immutable object behavior
- Study Python's internal memory management, heap, and reference counting

## Question 3: Python, BEGINNER

**Question:** Can you explain what happens when you assign a variable to another variable in Python, such as a = [1, 2, 3] followed by b = a? Do b and a point to the same object in memory?

**Answer:** Yes, a and b point to the same list. If I append to b then a changes too.

| Correctness | Depth | Relevance | Total |
| --- | --- | --- | --- |
| 10 | 8 | 10 | **9.3** |

**Feedback:** You correctly explained that assigning a variable to another creates a reference to the same object in memory, and demonstrated this with the mutable list example. To improve, you could briefly mention that Python assigns names to objects rather than storing values directly in variables.

**Strengths**

- Accurately answered that a and b point to the same list
- Correctly identified that mutating b will also affect a

**To improve**

- Explain the concept of object references and mutable vs. immutable objects in more detail

## Question 4: SQL, INTERMEDIATE

**Question:** How do indexes improve query performance in a relational database, and what are the trade-offs of having too many indexes on a frequently updated table?

**Answer:** An index makes queries faster because the database can find rows quickly. Too many indexes is bad because they take space.

| Correctness | Depth | Relevance | Total |
| --- | --- | --- | --- |
| 7 | 3 | 8 | **6** |

**Feedback:** You correctly identified that indexes speed up data retrieval and that they consume extra storage space. However, your answer lacks technical depth regarding how indexes work (such as B-trees) and how writes, updates, and deletes are negatively impacted by having too many indexes.

**Strengths**

- Identified faster query execution as a primary benefit
- Recognized that indexes consume storage space

**To improve**

- Explain the underlying data structure like B-trees
- Mention the performance cost on write operations such as INSERT, UPDATE, and DELETE

## Question 5: SQL, INTERMEDIATE

**Question:** Can you explain how a B-tree index structure facilitates faster data retrieval, and specifically describe how write operations like INSERT, UPDATE, and DELETE are affected when a table contains multiple indexes?

**Answer:** A B-tree keeps the indexed values sorted in a balanced tree of pages. To find a value the database starts at the root and follows one branch at each level until it reaches a leaf, which points to the row. The tree is shallow, so even with millions of rows it reads only a few pages instead of scanning the whole table. Because the leaves are in order, it also helps with ranges and ORDER BY. For writes, an INSERT must add an entry to every index on the table, and a full page may have to split. A DELETE has to remove or mark the entry in every index. An UPDATE has to change the indexes on the columns that changed. So each extra index makes writes slower and uses more space, and I would only index columns that are often used in WHERE, JOIN or ORDER BY.

| Correctness | Depth | Relevance | Total |
| --- | --- | --- | --- |
| 10 | 10 | 10 | **10** |

**Feedback:** You provided a clear and accurate explanation of how B-tree structures work for data retrieval and range scans. You also correctly detailed the performance overhead that multiple indexes introduce during INSERT, UPDATE, and DELETE operations.

**Strengths**

- Accurately explained B-tree traversal and logarithmic search complexity.
- Clearly described the impact of multiple indexes on write operations.
- Provided practical advice on when to create indexes.

**To improve**

None

## Final report

**Overall score: 7.4 / 10**, the average of 10, 1.7, 9.3, 6, 10.

| Average correctness | Average depth | Average relevance |
| --- | --- | --- |
| 7.6 | 6.4 | 8.2 |

**Strengths**

- You have a strong grasp of basic data structures like lists and tuples, clearly distinguishing their mutability and use cases.
- You accurately explain variable assignment, object references, and how mutating shared objects affects variables.
- You demonstrate an advanced understanding of B-tree index structures, logarithmic search complexity, and their impact on write operations.

**Weak areas**

- You need to deepen your knowledge of Python's internal memory management, including the heap, reference counting, and pass-by-object-reference mechanisms.
- You should study the performance trade-offs of database indexes on write operations like INSERT, UPDATE, and DELETE in more detail.

**Improvement suggestions**

- Review Python's internal memory management and reference counting to better understand how immutable and mutable types are handled in memory.
- Practice explaining pass-by-object-reference in Python to strengthen your understanding of function arguments and assignments.
- Explore how database indexes impact write performance on frequently updated tables to round out your SQL knowledge.
