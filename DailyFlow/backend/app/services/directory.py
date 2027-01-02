"""Display exclusions only. Keep account access and historical references intact."""


def listed(person):
    name = "".join((person.get("name") or "").casefold().split())
    return not (
        name in {"prasana(manager)", "prasanamanager"}
        or (name == "prasana" and person.get("role") in {"manager", "admin"})
    )
