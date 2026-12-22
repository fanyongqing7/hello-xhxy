---
title: 阿里面试：RAG中 RR 原理是什么？为什么它能解决ES稀疏检索和Milvus向量检索分数  的融合难题？
date: 2026-11-08
summary: ES 的关键词得分和 Milvus 的向量相似度能直接相加吗？用两段文档手算一遍倒数排名融合，看看平滑常数如何影响名次差距，以及何时需要按查询意图调整权重。
tags: [RAG, RRF, Elasticsearch, Milvus]
category: ai
draft: false
---

<!-- 页面由 src/blog/rag-rrf-four-questions.html 提供，此处维护博客收录信息。 -->
