import Foundation
import Synchronization
import Testing
@testable import Kanosena

struct ResultsTests {
    private func metric(_ json: String) throws -> Metric { try API.read(Data(json.utf8)) }

    @Test func readsNumbersHoweverTheyAreWritten() throws {
        #expect(try metric(#"{"label":"Reach","total":"1234"}"#).words == "1,234")
        #expect(try metric(#"{"label":"Reach","total":7}"#).words == "7")
        #expect(try metric(#"{"label":"Engagement","total":"4.27","average":true}"#).words == "4.3%")
        #expect(try metric(#"{"label":"Kept watching","total":"0.5","ratio":true}"#).words == "50%")
        #expect(try metric(#"{"label":"Reach","data":[]}"#).value == nil)
    }

    @Test func comparesOnlyWithRealNumbersFromBefore() throws {
        #expect(try metric(#"{"label":"Reach","total":"120","previous":{"total":"100","from":"a","to":"b"}}"#).change == .up(20))
        #expect(try metric(#"{"label":"Reach","total":"80","previous":{"total":"100"}}"#).change == .down(20))
        #expect(try metric(#"{"label":"Reach","total":"100","previous":{"total":"100"}}"#).change == .same)
        #expect(try metric(#"{"label":"Reach","total":"100","previous":{"total":"0"}}"#).change == nil)
        #expect(try metric(#"{"label":"Reach","total":"100"}"#).change == nil)
    }

    @Test func takesTheAddressOutOfANotice() {
        func text(_ content: String) -> String { Notice(content: content, createdAt: .now).text([:]) }
        #expect(text("Meet us at noon") == "Meet us at noon")
        #expect(text(#"<b>Bread &amp; cakes</b>: <a href="https://example.com/a">see it here</a>"#) == "Bread & cakes: see it here")
        #expect(text("Out on two: https://example.com/1 https://example.com/2") == "Out on two.")
    }

    /// The server's own sentences, with what is read and where it leads.
    @Test func readsWhatTheServerSays() throws {
        struct Said: Decodable { let content, text: String, post, leads: String? }
        let overview: PhoneOverview = try read("phone")
        let all = try JSONDecoder().decode([Said].self, from: fixture("notices-read"))
        #expect(all.count > 20)
        for said in all {
            let notice = Notice(content: said.content, createdAt: .now)
            #expect(notice.text(overview.names) == said.text)
            #expect(notice.isPractice(overview.practice) == (said.leads == "practice"))
            let lead: Notice.Lead? = switch said.leads {
            case "photos": .photos("740c1b06-31cc")
            case "website": .website
            default: said.post.flatMap(URL.init).map(Notice.Lead.post)
            }
            #expect(notice.lead(overview.practice) == lead, "\(said.content)")
        }
    }

    @Test func readsWhereANotificationLeads() {
        #expect(Tap(["type": "fail", "organizationId": "o", "aps": [:]])?.business == "o")
        #expect(Tap(["aps": [:]]) == nil)
        func photos(_ page: Any) -> String? { Tap(["type": "info", "page": page])?.photos }
        #expect(photos("/photo-posts?batch=740c1b06-31cc") == "740c1b06-31cc")
        for page in ["/launches", "/photo-posts", "/photo-posts?batch=", "/photo-posts?batch=a/../b", "/photo-posts?batch=a&b=c", "https://example.com/photo-posts?batch=a", ""] { #expect(photos(page) == nil) }
        #expect(photos(3) == nil)
    }
}

@MainActor
struct PostResultsTests {
    private func example() throws -> PostResults { try API.read(try fixture("post-results")) }
    private nonisolated func answer(_ ids: ClosedRange<Int>, of all: Int, again: Int? = nil, channel: String? = nil) throws -> PostResults {
        let rows = ids.map { #"{"id":"p\#($0)","group":"g\#($0)","channelId":"c","at":"2026-12-24T13:18:38.348Z","text":"","picture":null,"repeats":false,"likes":\#($0)}"# }
        return try API.read(Data(#"{"days":30,"channel":\#(channel.map { "\"\($0)\"" } ?? "null"),"simulated":false,"channels":[],"posts":{"value":\#(all),"before":null,"counted":1},"totals":null,"list":[\#(rows.joined(separator: ","))],"more":\#(all - ids.upperBound - 1),"checking":{"left":0,"again":\#(again.map(String.init) ?? "null")}}"#.utf8))
    }

    @Test func aNumberWeDontHaveIsNeverNought() throws {
        let data = try example()
        #expect(data.list[0][.views] == 1840 && data.list[0][.clicks] == nil && !data.list[1].hasNumbers)
        #expect(ResultWords.number(nil) == "We don’t know" && ResultWords.number(0) == "0")
        #expect(Count.likes.said(126) == "126 likes" && Count.comments.said(1) == "1 comment" && Count.shares.said(0) == "0 shares" && Count.clicks.said(nil) == "We don’t know the clicks")
        // totals can be missing altogether, and so can views that can't be added up
        let totals = try #require(data.totals)
        #expect(totals[.views] == nil && totals[.likes]?.value == 274)
        #expect(try answer(0...1, of: 2).totals == nil)
        // a post on a channel that isn't in the list
        #expect(!data.channels.contains { $0.id == data.list[1].channelId })
        #expect(data.channels.last?.noNumbers?.isEmpty == false)
    }

    @Test func comparesOnlyWhatCanBeCompared() throws {
        let data = try example(), likes = try #require(data.totals?.likes)
        #expect(likes.earlier == 119 && ResultWords.compared(274, 119) == "Up from 119")
        #expect(ResultWords.compared(5, 1200) == "Down from 1,200" && ResultWords.compared(5, 5) == "Same as before")
        #expect(ResultWords.outOf(likes, 6) == "From 5 of 6 posts" && ResultWords.outOf(likes, 5) == nil)
        #expect(PostResults.Total(value: 5, from: 1, before: 0, beforeFrom: 0).earlier == nil)
        #expect(PostResults.Total(value: 5, from: 1, before: 0, beforeFrom: 2).earlier == 0)
        // the server says nothing at all about before when the two can't be compared
        let alone: PostResults.Total = try API.read(Data(#"{"value":5,"from":1,"before":null,"beforeFrom":null}"#.utf8))
        #expect(alone.value == 5 && alone.earlier == nil)
        let week: PostResults = try API.read(try fixture("post-results-week"))
        #expect(week.totals?.likes?.value == 375 && week.totals?.likes?.earlier == nil && week.totals?.shares?.earlier == 8)
        #expect(PostResults.Total(value: nil, from: 0, before: 4, beforeFrom: 2).earlier == nil)
        #expect(data.posts.earlier == 2)
        let repeated = PostResults.Posts(value: 3, before: 2, repeated: true, counted: 3)
        #expect(repeated.earlier == nil && ResultWords.comparison(repeated, 90) == "A repeating post counts once, with its latest numbers, so we can’t compare with the 90 days before.")
        #expect(ResultWords.comparison(.init(value: 3, before: 0, repeated: nil, counted: 3), 7) == "No posts went out in the 7 days before, so there’s nothing to compare with yet.")
        #expect(ResultWords.comparison(.init(value: 3, before: nil, repeated: false, counted: 3), 7) == nil)
    }

    @Test func showsMoreAndNoPostTwice() async throws {
        let feed = ResultsFeed(), asked = Mutex<[[Int]]>([])
        let ask: ResultsFeed.Ask = { _, offset, limit in
            asked.withLock { $0.append([offset, limit]) }
            // one more came in at the top since
            return try offset == 0 ? answer(0...19, of: 45) : answer((offset - 1)...min(offset + 18, 45), of: 46)
        }
        await feed.watch(ask)
        await feed.more(ask)
        #expect(feed.data?.list.map(\.id) == (0...38).map { "p\($0)" })
        await feed.more(ask)
        await feed.more(ask)
        #expect(feed.data?.list.map(\.id) == (0...45).map { "p\($0)" } && feed.data?.more == 0)
        #expect(asked.withLock { $0 } == [[0, 20], [20, 20], [40, 20]])
    }

    @Test func lookingAgainKeepsWhatIsFurtherDown() async throws {
        let feed = ResultsFeed(), last = Mutex(0)
        let ask: ResultsFeed.Ask = { _, offset, limit in
            last.withLock { $0 = limit }
            return try answer(offset...min(offset + limit - 1, 129), of: 130)
        }
        await feed.watch(ask)
        for _ in 0..<5 { await feed.more(ask) }
        await feed.watch(ask)
        #expect(last.withLock { $0 } == 100 && feed.data?.list.count == 120)
        await feed.more(ask)
        #expect(feed.data?.list.map(\.id) == (0...129).map { "p\($0)" })
    }

    @Test func asksAgainWhileTheServerCountsAndThenStops() async throws {
        let feed = ResultsFeed(), times = Mutex(0)
        await feed.watch { _, _, _ in try answer(0...1, of: 2, again: times.withLock { $0 += 1; return $0 } < 2 ? 1 : nil) }
        #expect(times.withLock { $0 } == 2)
    }

    @Test func aLateAnswerNeverLandsUnderAnotherChoice() async throws {
        let feed = ResultsFeed()
        let ask: ResultsFeed.Ask = { choice, _, _ in
            if choice.channel == nil { try await Task.sleep(for: .milliseconds(80)) }
            if choice.channel == "down" { throw Problem.offline }
            return try choice.channel == nil ? answer(0...4, of: 7) : answer(5...6, of: 7, channel: choice.channel == "gone" ? nil : choice.channel)
        }
        let slow = Task { await feed.watch(ask) }
        try await Task.sleep(for: .milliseconds(20))
        feed.choice.channel = "a"
        await feed.watch(ask)
        await slow.value
        #expect(feed.data?.list.map(\.id) == ["p5", "p6"] && feed.isCurrent)
        // the old numbers stay, but aren't said to be this channel's
        feed.choice.channel = "down"
        await feed.watch(ask)
        #expect(feed.problem == .offline && !feed.isCurrent)
        feed.choice.channel = "gone"
        await feed.watch(ask)
        #expect(feed.choice.channel == nil && feed.isCurrent && feed.problem == nil)
    }

    @Test func asksInTheServersWords() {
        #expect(ResultsChoice().query(offset: 0, limit: 20) == ["days": "30", "sort": "best", "limit": "20", "offset": "0"])
        #expect(ResultsChoice(days: 7, sort: .newest, channel: "c").query(offset: 20, limit: 20)["channel"] == "c")
    }
}
