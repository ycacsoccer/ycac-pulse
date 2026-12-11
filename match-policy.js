/* Match classification and the standard participation rates for non-members. */
(() => {
  function officialStatus(match = {}) {
    if (typeof match.is_official === "boolean") return match.is_official;
    if (match.competition === "TML Division 3") return true;
    if (match.competition === "Friendly Match") return false;
    return null;
  }

  function statusKey(match) {
    const official = officialStatus(match);
    if (official === null) return "matchTypeUnknown";
    return official ? "matchTypeOfficial" : "matchTypeUnofficial";
  }

  function nonMemberRates(match) {
    const official = officialStatus(match);
    return { student: 500, nonStudent: official === null ? null : official ? 1000 : 500 };
  }

  function feeForAppearance(player, match, position) {
    if (player?.is_ycac_member === true) return { amount: 0, reason: "member" };
    if (player?.is_ycac_staff === true) return { amount: 0, reason: "staff" };
    if ((position || player?.primary_position) === "GK") return { amount: 0, reason: "goalkeeper" };
    if (player?.is_ycac_member !== false) return { amount: null, reason: "membershipUnknown" };
    const { student, nonStudent } = nonMemberRates(match);
    const amount = player.is_student === true ? student : nonStudent;
    return { amount, reason: amount === null ? "rateUnknown" : "standard" };
  }

  function participationFee(player, match, position) {
    const { amount, reason } = feeForAppearance(player, match, position);
    return reason === "standard" ? amount : null;
  }

  const standaloneEvent = (match) => String(match.id || "").startsWith("b-event-");
  const isMemberOrStaff = (player) => player?.is_ycac_member === true || player?.is_ycac_staff === true;
  const api = { officialStatus, statusKey, nonMemberRates, participationFee, feeForAppearance, standaloneEvent, isMemberOrStaff };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.YCACMatchPolicy = api;
})();
