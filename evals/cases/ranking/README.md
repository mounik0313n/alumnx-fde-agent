# Ranking cases

Real job pools from the Alumnx Jobs MCP (search only, public listings) for the two fictional test resumes,
captured on 1 Jan 2027, each job labelled for that candidate:

- **2, strong:** the role is what the candidate is looking for, and its experience range fits their years.
- **1, okay:** a nearby role (for example data engineering for an AI engineer), or the right role up to two years
  more senior than the candidate, or a junior role on exactly their stack.
- **0, poor:** a different job family (product, sales, operations), an intern or fresher role for an experienced
  candidate, a role more than two years too senior, or an office role in another country.

Location inside India only breaks ties: an office role in another Indian city keeps its label.
The labels were written by reading each listing against these rules. Review and edit them freely;
`npm run eval:ranking` reports how both orders score against them.
