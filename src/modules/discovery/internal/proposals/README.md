# Proposals Feature

Sub-module of Discovery managing landlord `PROPOSAL` records responding to customer housing-wanted posts.

## Responsibilities

- Landlord submits proposals with proposed rent and introductory message.
- Customer views, accepts, or declines proposals.
- Emits domain events (`proposal_created`) for in-app notification alerts.
