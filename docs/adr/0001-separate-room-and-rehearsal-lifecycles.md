# Keep Room and Rehearsal as separate lifecycle entities

Room is the Instructor-owned assignment shared by many Students; Rehearsal is one Student's execution and Evidence. They remain separate entities because their ownership, cardinality, mutability, and state transitions differ, while a deep Rehearsal workspace interface hides their coordination from the browser. Collapsing them would either duplicate immutable Room configuration per Student or mix shared authoring state with isolated Student Evidence.
