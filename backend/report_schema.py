def strings(fields):
    return {key: {"type": "string"} for key in fields.split()}


def record(fields="", *, optional=(), **nested):
    properties = strings(fields)
    properties.update(nested)
    return {"type": "object", "properties": properties,
            "required": [key for key in properties if key not in optional]}


def array(item):
    return {"type": "array", "items": item}


_strings = array({"type": "string"})
_quotes = array(record("quote", page={"type": "integer"}))
_methods = array(record("name category use spec evidence"))
_background = record("ko en definition easy paper_id evidence", optional=("paper_id", "evidence"))
_parent = record("ko en definition easy paper_id evidence", optional=("parent", "paper_id", "evidence"),
                 parent=_background)
_rank = {"type": "integer", "minimum": 1, "maximum": 5}

REPORT_SCHEMAS = {
    "HB:paper": record(
        "title topic question importance subject finding difficulty prerequisite",
        quotes=_quotes,
        terms=array(record("source ko en abbr sense")),
        methods=_methods,
    ),
    "HB:method_tail": record(methods=_methods),
    "HB:concepts": record(items=array(record(
        "id definition easy precise importance paper_id evidence", optional=("parent", "paper_id", "evidence"),
        specialization=_rank, parent=_parent,
    ))),
    "HB:methods": record(items=array(record("id family purpose principle output caution contrast",
                                             optional=("contrast",)))),
    "HB:foundations": record(
        items=array(record("ko en definition easy paper_id evidence", optional=("paper_id", "evidence"),
                           specialization=_rank)),
        groups=array(record("title", members=_strings)), optional=("groups",),
    ),
    "HM:paper": record("title field paper_type summary limitation_for_hypo",
                       key_results=_strings, limitations=_strings, quotes=_quotes),
    "HM:hypotheses": record("field lab_overview", hypotheses=array(record(
        "id", source_ids=_strings,
        **strings("prior_evidence prior_phrase rationale novelty name baseline indicator prediction_tail "
                  "interpretation alternative_explanation uncertainty"),
        overlap={"type": "string", "enum": ["extension", "reported", "uncertain"]},
        impact_desc={"type": "string"},
        impact_stars={"type": "string", "enum": ["★" * i + "☆" * (5-i) for i in range(1, 6)]},
        **strings("feasibility period estimated_cost"),
    ))),
}
