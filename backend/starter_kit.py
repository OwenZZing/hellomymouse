from __future__ import annotations


def _name(value):
    return " ".join(value.split()) if isinstance(value, str) else ""


def _items(paper, field):
    values = paper.get(field)
    return values if isinstance(values, list) else []


def _records(paper, field):
    for item in _items(paper, field):
        item = item if isinstance(item, dict) else {"name": item}
        name = _name(item.get("name"))
        if name:
            yield {**item, "name": name}


def paper_record(analysis, filename, title, is_reference, quotes):
    if not isinstance(analysis, dict) or not analysis or "error" in analysis:
        raise ValueError("Invalid JSON paper analysis")
    record = {
        "filename": filename, "title": title or filename, "is_reference": is_reference,
        "quotes": quotes,
    }
    for key in ("field", "method_tag", "summary", "paper_type", "limitation_for_hypo"):
        record[key] = _name(analysis.get(key))
    for key in ("techniques", "key_results", "limitations", "future_directions", "key_terms"):
        record[key] = [_name(value) for value in _items(analysis, key) if _name(value)]
    for key in ("equipment_details", "software_and_tools"):
        record[key] = list(_records(analysis, key))
    return record


def _source(paper, index):
    return {"source_id": f"P{index}", "filename": paper.get("filename", ""),
            "title": paper.get("title") or paper.get("filename", ""),
            "is_reference": bool(paper.get("is_reference"))}


def synthesis_papers(papers):
    records = []
    for i, paper in enumerate(papers, 1):
        record = {**paper, **_source(paper, i)}
        record.pop("quotes", None)
        if record["is_reference"]:
            for key in ("equipment_details", "techniques", "software_and_tools"):
                record.pop(key, None)
        if len(papers) > 5:
            for key in ("key_results", "limitations", "future_directions"):
                record[key] = [value[:220] for value in _items(paper, key)[:2]]
            record["summary"] = paper.get("summary", "")[:450]
            for key in ("equipment_details", "software_and_tools"):
                if key in record:
                    record[key] = [item["name"] for item in _records(record, key)]
        records.append(record)
    return records


def lab_inventory(papers):
    groups = {"techniques": {}, "equipment_details": {}, "software_and_tools": {}}
    for i, paper in enumerate(papers, 1):
        if paper.get("is_reference"):
            continue
        for field, group in groups.items():
            for record in _records(paper, field):
                catalog = _name(record.get("catalog_number")) if field == "equipment_details" else ""
                key = (record["name"].casefold(), catalog.casefold())
                item = group.setdefault(key, {"name": record["name"], "sources": []})
                source = f"P{i}"
                if source not in item["sources"]:
                    item["sources"].append(source)
                for attr in ("version", "purpose", "manufacturer", "catalog_number"):
                    value = _name(record.get(attr))
                    if value:
                        item.setdefault(attr, value)
    software = list(groups["software_and_tools"].values())
    for item in software:
        item["count"] = len(item["sources"])
    software.sort(key=lambda item: (-item["count"], item["name"].casefold()))
    return {"techniques": list(groups["techniques"].values()),
            "equipment_or_models": list(groups["equipment_details"].values()),
            "software_and_tools": software}


def attach_sources(result, papers):
    summaries = []
    for i, paper in enumerate(papers, 1):
        findings = _items(paper, "key_results")
        limits = _items(paper, "limitations")
        software = {}
        for item in _records(paper, "software_and_tools"):
            software.setdefault(item["name"].casefold(), item["name"])
        summaries.append({
            **_source(paper, i),
            "method_tag": paper.get("method_tag", ""), "paper_type": paper.get("paper_type", ""),
            "summary": paper.get("summary", ""), "key_finding": findings[0] if findings else "",
            "limitation": paper.get("limitation_for_hypo") or (limits[0] if limits else ""),
            "quotes": paper.get("quotes", []),
            "software": list(software.values()),
        })
    result["paper_summaries"] = summaries
    generated = result.get("lab_capabilities") or {}
    inventory = lab_inventory(papers)
    for field in ("techniques", "equipment_or_models"):
        descriptions = {item["name"].casefold(): _name(item.get("description"))
                        for item in _records(generated, field)} if isinstance(generated, dict) else {}
        for item in inventory[field]:
            item["description"] = descriptions.get(item["name"].casefold()) or item.get("purpose", "")
            source_text = " · ".join(item["sources"])
            item["lab_status" if field == "techniques" else "notes"] = source_text
    result["lab_capabilities"] = inventory
    sources = {paper["source_id"]: paper["filename"] for paper in summaries}
    for hypothesis in result.get("hypotheses", []):
        ids = [key for key in _items(hypothesis, "source_ids") if isinstance(key, str) and key in sources]
        hypothesis["source_ids"] = list(dict.fromkeys(ids))
        hypothesis["source_papers"] = [f"{key} {sources[key]}" for key in hypothesis["source_ids"]]
    return result
