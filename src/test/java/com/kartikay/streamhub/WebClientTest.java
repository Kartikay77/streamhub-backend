package com.kartikay.streamhub;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kartikay.streamhub.entity.Role;
import com.kartikay.streamhub.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:webclient;MODE=MySQL;DB_CLOSE_DELAY=-1",
    "spring.datasource.driver-class-name=org.h2.Driver",
    "spring.datasource.username=sa",
    "spring.datasource.password=",
    "spring.jpa.hibernate.ddl-auto=create-drop",
    "spring.cache.type=simple",
    "app.jwt.secret=isolated-test-only-signing-key-at-least-32-bytes"
})
@AutoConfigureMockMvc
class WebClientTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired UserRepository users;
    private String bearer;

    private JsonNode call(MockHttpServletRequestBuilder request) throws Exception {
        if (bearer != null) request.header("Authorization", bearer);
        var response = mvc.perform(request.contentType("application/json"))
                .andExpect(status().is2xxSuccessful()).andReturn().getResponse();
        return json.readTree(response.getContentAsByteArray());
    }

    @Test
    void webClientContract() throws Exception {
        for (String file : new String[]{"index.html", "style.css", "app.js"}) {
            mvc.perform(get("/stream/" + file)).andExpect(status().isOk());
        }
        String credentials = """
                {"email":"reader@example.org","password":"test-password"}
                """;
        call(post("/api/auth/register").content("""
                {"email":"reader@example.org","password":"test-password","name":"Reader"}
                """));
        var login = call(post("/api/auth/login").content(credentials));
        assertEquals("ROLE_USER", login.path("role").asText());
        String reader = "Bearer " + login.get("token").asText();
        mvc.perform(get("/api/admin/dashboard").header("Authorization", reader))
                .andExpect(status().isForbidden());

        call(post("/api/auth/register").content("""
                {"email":"editor@example.org","password":"test-password","name":"Editor"}
                """));
        var editor = users.findByEmail("editor@example.org").orElseThrow();
        editor.setRole(Role.ROLE_ADMIN);
        users.save(editor);
        var admin = call(post("/api/auth/login").content(credentials.replace("reader@", "editor@")));
        assertEquals("ROLE_ADMIN", admin.get("role").asText());
        bearer = "Bearer " + admin.get("token").asText();
        assertEquals(2, call(get("/api/admin/dashboard")).get("users").asInt());
        String film = """
                {"title":"Solaris","genre":"Drama","rating":8.2,"releaseYear":1972}
                """;
        long id = call(post("/api/content").content(film)).get("id").asLong();
        String detail = "/api/content/" + id;
        call(get(detail));
        call(put(detail).content(film.replace("Solaris", "Updated")));
        assertEquals("Updated", call(get(detail)).get("title").asText());
        call(delete(detail));
        id = call(post("/api/content").content(film)).get("id").asLong();
        bearer = null;
        assertEquals(1, call(get("/api/content?size=12&page=0&sort=rating,desc")).get("content").size());
        assertEquals(1, call(get("/api/content/search?keyword=Solaris")).size());
        assertEquals(1, call(get("/api/content/genre/Drama")).size());

        bearer = reader;
        call(post("/api/user/favorites").content("{\"contentId\":" + id + "}"));
        call(post("/api/user/watch-history").content("{\"contentId\":" + id + ",\"watchedMinutes\":35}"));
        for (String route : new String[]{"favorites", "watch-history"}) {
            var row = call(get("/api/user/" + route)).get(0);
            assertFalse(row.has("user"));
            assertEquals(id, row.get("content").get("id").asLong());
        }
        for (String tier : new String[]{"BASIC", "PREMIUM"}) {
            var subscription = call(post("/api/subscriptions").content("{\"tier\":\"" + tier + "\"}"));
            assertFalse(subscription.has("user"));
            assertEquals(tier, subscription.get("tier").asText());
        }
        call(delete("/api/subscriptions"));
        assertEquals("CANCELED", call(get("/api/subscriptions")).get(0).get("status").asText());
    }
}
