---
title: 京东二面追问：你的RAG链路里，向量检索已经能召回相关文档了，为什么还要单独加一个Rerank环节？直接把召回的Top-K丢给大模型不行吗？
date: 2026-10-10
summary: 向量检索找到了主题相近的文档，排在最前面的却未必能回答问题。对比双塔模型与交叉编码器，看两阶段检索如何兼顾响应速度和排序质量。
tags: [RAG, Rerank, 向量检索, 面试]
category: ai
draft: false
---

<!-- 正文由 src/blog/rag-rerank.html 提供，此处维护收录信息。 -->
